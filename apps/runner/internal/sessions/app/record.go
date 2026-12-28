package app

import (
	"reflect"
	"slices"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// decide applies a command's outcome: Stop, Close, Restart, Adopt, EndAll. The
// state is the command's to say. Everything else is the record's as it stands
// now, with the command's own edits made to it, so what was written while the
// command worked (a choice to keep the session, the conversation its agent
// moved to) stays. session is what the command read when it began; it is the
// record itself only for a session that has none.
//
// It is announced when the state or the login URL differs from what was stored
// before it, so a stop that a refresh already saw is not announced twice.
func (s *Service) decide(session domain.Session, state domain.State, loginURL string, edits ...func(*domain.Session)) domain.Session {
	var announce, ended bool
	next, written, publisher := s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
		before := session
		if known {
			before = cur
		}
		announce = before.State != state || (loginURL != "" && before.LoginURL != loginURL)
		ended = before.State.Live() && !state.Live()
		next := before.Clone()
		for _, edit := range edits {
			edit(&next)
		}
		next.State = state
		if loginURL != "" {
			next.LoginURL = loginURL
		}
		if announce {
			next.Updated = s.now().UTC()
		}
		return next, !known || !reflect.DeepEqual(next, cur)
	})
	if !written {
		return next
	}
	if ended {
		s.discardFiles(next.ID)
	}
	if !state.Live() && state != domain.StateCreating {
		s.watches.drop(next.ID)
	}
	if announce {
		publisher.SessionChanged(next)
	}
	if ended {
		s.announced(next, true)
	}
	return next
}

// Listen adds a listener: it hears every change of state, and every end, of
// every session from then on.
func (s *Service) Listen(l Listener) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.listeners = append(s.listeners, l)
}

// announced tells the listeners a session moved, after it was written, and
// lets go of what an ended session's agent reported.
func (s *Service) announced(next domain.Session, stateChanged bool) {
	if !next.State.Live() {
		s.observer.forget(next.ID)
		s.presence.forget(next.ID)
	}
	s.mu.Lock()
	if e, ok := s.entries[next.ID]; ok && !next.State.Live() {
		// Its next agent is heard afresh, whatever it says first.
		e.heard, e.lookAt, e.blockHeard = "", time.Time{}, time.Time{}
	}
	listeners := slices.Clone(s.listeners)
	s.mu.Unlock()
	for _, l := range listeners {
		l.SessionMoved(next, stateChanged)
	}
}

// reportDecision tells the control plane what a session's agent waits on the
// person for, after a refresh observed it, whenever that changed: a decision
// that appears, one that is replaced by another, and one that clears. Only a
// blocked agent waits on one. The question comes from the agent's transcript
// (an AskUserQuestion call with no result yet) and, when there is none, a
// permission dialog from the screen body; nothing is reported for a session
// that never had one in this process.
func (s *Service) reportDecision(session domain.Session, body string) {
	var decision *domain.Decision
	if session.State == domain.StateBlocked {
		decision = s.pendingDecision(session, body)
	}
	id := ""
	if decision != nil {
		id = decision.ID
	}
	s.mu.Lock()
	e, held := s.entries[session.ID]
	if !held || e.decision == id {
		s.mu.Unlock()
		return
	}
	e.decision = id
	publisher := s.publisher
	s.mu.Unlock()
	publisher.DecisionChanged(session, decision)
}

// pendingDecision is the decision a blocked agent waits on, or nil when it
// cannot be read: the transcript's open question first, since its picker is
// also a numbered list, then Claude Code's permission dialog, its command as
// the transcript has it.
func (s *Service) pendingDecision(session domain.Session, body string) *domain.Decision {
	var commands []string
	if reader := s.readersOf(session).Transcripts; reader != nil && session.Launch.Conversation != "" {
		if decision, ok := reader.OpenQuestion(session.Agent, session.Launch.Conversation); ok {
			return &decision
		}
		commands = reader.OpenCommands(session.Agent, session.Launch.Conversation)
	}
	if session.Agent != domain.AgentClaude {
		return nil
	}
	if decision, ok := domain.PermissionDecision(body, commands...); ok {
		return &decision
	}
	return nil
}

// discardFiles drops a session's pasted files. They were for the agent in
// the tmux session; once it is gone (stopped, closed, lost to a reboot)
// nothing will read them. decide and observe call it as a session stops, and
// a create whose agent never started drops what it saved.
func (s *Service) discardFiles(id string) {
	if s.files != nil {
		_ = s.files.Discard(id)
	}
	if s.agentStarted != nil {
		s.agentStarted.Forget(id)
	}
}

// record stores a session a create made.
func (s *Service) record(session domain.Session) {
	s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
		return session, !known || !reflect.DeepEqual(session, cur)
	})
}

// changeWindows edits the list of windows as it stands now, without
// announcing it.
func (s *Service) changeWindows(id string, change func([]domain.Window) []domain.Window) {
	s.commit(id, func(cur domain.Session, known bool) (domain.Session, bool) {
		if !known {
			return cur, false
		}
		cur.Windows = change(cur.Windows)
		cur.Updated = s.now().UTC()
		return cur, true
	})
}

// commit is the one write path into the map. apply sees the current record
// under mu and returns what to store and whether to store it at all; a write
// bumps the session's revision and persists the map, a no-op touches
// neither. It returns the record as it now stands, whether it was written,
// and the publisher to announce it to once the locks are released.
//
// Closed is the end of a session: a command that a close overtook writes a
// copy from before it, and would bring back a session whose worktree is gone.
//
// A failed save is not worth failing a live session for: the map is a cache,
// and the control plane and tmux both still know the truth.
func (s *Service) commit(id string, apply func(cur domain.Session, known bool) (domain.Session, bool)) (domain.Session, bool, Publisher) {
	// The save lock is taken first and held across both the snapshot and the
	// write, so snapshots reach the disk in the order they were taken.
	if s.store != nil {
		s.save.Lock()
		defer s.save.Unlock()
	}
	s.mu.Lock()
	e := s.entryLocked(id)
	next, write := apply(e.session.Clone(), e.known)
	if write && e.known && e.session.State == domain.StateClosed && next.State != domain.StateClosed {
		next, write = e.session, false
	}
	next = next.Clone()
	publisher := s.publisher
	if !write {
		s.tidyLocked(id)
		s.mu.Unlock()
		return next, false, publisher
	}
	e.session, e.known, e.unfinished = next.Clone(), true, nil
	e.rev++
	var snapshot []domain.Session
	if s.store != nil {
		snapshot = s.snapshotLocked()
	}
	s.mu.Unlock()

	if s.store != nil {
		s.persist(snapshot)
	}
	return next, true, publisher
}

// persist writes the sessions to disk. A write that fails is not the caller's
// failure, whose change holds in memory and goes with the next one that lands:
// SavesFailing says it meanwhile. Callers hold save.
func (s *Service) persist(sessions []domain.Session) {
	err := s.store.Save(sessions)
	s.mu.Lock()
	defer s.mu.Unlock()
	if err != nil && s.saveErr == nil {
		s.savesFailing = s.now()
	}
	s.saveErr = err
}

// SavesFailing is since when the sessions have not been written to disk, and
// why; a nil error is that the last write landed.
func (s *Service) SavesFailing() (since time.Time, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.saveErr == nil {
		return time.Time{}, nil
	}
	return s.savesFailing, s.saveErr
}

// snapshotLocked is everything the store keeps. Callers hold mu.
func (s *Service) snapshotLocked() []domain.Session {
	snapshot := make([]domain.Session, 0, len(s.entries))
	for _, e := range s.entries {
		if e.known {
			snapshot = append(snapshot, e.session.Clone())
		}
		if e.unfinished != nil {
			snapshot = append(snapshot, e.unfinished.Clone())
		}
	}
	return snapshot
}
