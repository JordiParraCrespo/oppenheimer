package app

import (
	"reflect"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// hold marks a command as working on a session until the returned release
// runs. Observations are dropped while one is, and taking the hold moves the
// revision on, so a refresh that read the session before the command started
// cannot write after it either, even when the command ends up writing
// nothing.
func (s *Service) hold(id string) (release func()) {
	s.mu.Lock()
	s.busy[id]++
	s.revs[id]++
	s.mu.Unlock()
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.busy[id]--; s.busy[id] <= 0 {
			delete(s.busy, id)
			if _, known := s.sessions[id]; !known {
				delete(s.revs, id)
			}
		}
	}
}

// decide applies a command's outcome: Stop, Close, Restart, Adopt, EndAll. A
// command is authoritative, so its copy is what is stored. It is announced
// when the state or the login URL differs from what was stored before it, so
// a stop that a refresh already saw is not announced twice.
func (s *Service) decide(session domain.Session, state domain.State, loginURL string) domain.Session {
	var announce, ended bool
	next, written, publisher := s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
		before := session
		if known {
			before = cur
		}
		announce = before.State != state || (loginURL != "" && before.LoginURL != loginURL)
		ended = before.State.Live() && !state.Live()
		next := session.Clone()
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
	last, had := s.decisions[session.ID]
	if last == id && (had || id == "") {
		s.mu.Unlock()
		return
	}
	if id == "" {
		delete(s.decisions, session.ID)
	} else {
		s.decisions[session.ID] = id
	}
	publisher := s.publisher
	s.mu.Unlock()
	publisher.DecisionChanged(session, decision)
}

// pendingDecision is the decision a blocked agent waits on, or nil when it
// cannot be read: the transcript's open question first, since its picker is
// also a numbered list, then Claude Code's permission dialog.
func (s *Service) pendingDecision(session domain.Session, body string) *domain.Decision {
	if reader := s.readersOf(session).Transcripts; reader != nil && session.Launch.Conversation != "" {
		if decision, ok := reader.OpenQuestion(session.Agent, session.Launch.Conversation); ok {
			return &decision
		}
	}
	if session.Agent != domain.AgentClaude {
		return nil
	}
	if decision, ok := domain.PermissionDecision(body); ok {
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

// record stores what a command built (a new session, a changed list of
// windows) without announcing it.
func (s *Service) record(session domain.Session) {
	s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
		return session, !known || !reflect.DeepEqual(session, cur)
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
	cur, known := s.sessions[id]
	next, write := apply(cur.Clone(), known)
	if write && known && cur.State == domain.StateClosed && next.State != domain.StateClosed {
		next, write = cur, false
	}
	next = next.Clone()
	publisher := s.publisher
	if !write {
		s.mu.Unlock()
		return next, false, publisher
	}
	s.sessions[id] = next.Clone()
	delete(s.unfinished, id)
	s.revs[id]++
	var snapshot []domain.Session
	if s.store != nil {
		snapshot = s.snapshotLocked()
	}
	s.mu.Unlock()

	if s.store != nil {
		_ = s.store.Save(snapshot)
	}
	return next, true, publisher
}

// snapshotLocked is everything the store keeps. Callers hold mu.
func (s *Service) snapshotLocked() []domain.Session {
	snapshot := make([]domain.Session, 0, len(s.sessions)+len(s.unfinished))
	for _, item := range s.sessions {
		snapshot = append(snapshot, item.Clone())
	}
	for _, item := range s.unfinished {
		snapshot = append(snapshot, item.Clone())
	}
	return snapshot
}
