package app

import (
	"context"
	"errors"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Refresh re-reads window 0 of one session and updates the state and the
// login URL. It is what a single-session read calls; the poll loop uses
// RefreshAll, which lists the tmux server once for every session.
//
// What it sees is an observation, not a decision: it is dropped if a command
// wrote the session meanwhile, and it never moves a session out of
// `stopped` or `closed`.
func (s *Service) Refresh(ctx context.Context, id string) (domain.Session, error) {
	session, rev, err := s.recordedAt(id)
	if err != nil {
		return domain.Session{}, err
	}
	if !session.State.Live() {
		return session, nil
	}
	alive, err := s.terminals.Has(ctx, session.TmuxName())
	if err != nil {
		return session, err
	}
	if !alive {
		// The tmux session is gone — a host reboot, or someone killed it.
		// The worktree is intact, so this is `stopped`, not `closed`.
		next := s.observe(session, rev, observation{state: domain.StateStopped})
		s.reportDecision(next, "")
		return next, nil
	}
	screen, err := s.terminals.Capture(ctx, session.Target(0))
	if err != nil {
		return session, err
	}
	s.scanWatches(session.ID, screen.Body)
	next := s.observe(session, rev, s.observer.observe(session, screen))
	s.reportDecision(next, screen.Body)
	return next, nil
}

// RefreshAll refreshes every live session and returns the whole list, newest
// first. It is the poll loop's pass: one `list-panes` for the host, which
// says which tmux sessions are still there and what title each agent set,
// then one `capture-pane` per session that is. A session missing from the
// listing is `stopped`. When the listing itself fails nothing is marked
// stopped: not being able to ask is not an answer.
func (s *Service) RefreshAll(ctx context.Context) ([]domain.Session, error) {
	type seen struct {
		session domain.Session
		rev     uint64
	}
	s.mu.Lock()
	var live []seen
	for id, session := range s.recordsLocked() {
		if session.State.Live() {
			live = append(live, seen{session: session.Clone(), rev: s.entries[id].rev})
		}
	}
	s.mu.Unlock()
	// A session that stopped, closed or went since the last pass takes its
	// watches with it.
	s.pruneWatches()
	if len(live) == 0 {
		return s.List(), nil
	}

	panes, err := s.terminals.Panes(ctx)
	if err != nil {
		return s.List(), err
	}
	present := map[string]bool{}
	titles := map[string]string{}
	for _, pane := range panes {
		present[pane.Session] = true
		// `<name>:0` addresses window 0's active pane.
		if pane.Window == 0 && (pane.Active || titles[pane.Session] == "") {
			titles[pane.Session] = pane.Title
		}
	}

	var errs []error
	for _, item := range live {
		session := item.session
		name := session.TmuxName()
		if !present[name] {
			s.reportDecision(s.observe(session, item.rev, observation{state: domain.StateStopped}), "")
			continue
		}
		body, err := s.terminals.CaptureBody(ctx, session.Target(0))
		if err != nil {
			errs = append(errs, err)
			continue
		}
		s.scanWatches(session.ID, body)
		obs := s.observer.observe(session, Screen{Body: body, Title: titles[name]})
		s.reportDecision(s.observe(session, item.rev, obs), body)
	}
	return s.List(), errors.Join(errs...)
}

// RefreshReported refreshes the sessions whose agent says it is doing something
// else than when this last looked, and reports whether there were any. It costs
// next to nothing while no agent speaks, so a loop can ask it far more often
// than RefreshAll, which stays the truth: a word missed here is read there.
//
// An agent that says it is blocked is looked at once it has said so for
// BlockedConfirmAfter. What a person answers sooner, or an agent settles by
// itself, is then no news to anyone else, unless RefreshAll came by meanwhile.
func (s *Service) RefreshReported(ctx context.Context) (bool, error) {
	if s.observer.program == nil {
		return false, nil
	}
	moved := s.observer.program.Moved()
	s.mu.Lock()
	var due, live []string
	for id, session := range s.recordsLocked() {
		if session.State.Live() {
			live = append(live, id)
		}
	}
	s.mu.Unlock()
	for _, id := range live {
		if moved {
			s.listen(id)
		}
		if s.dueToLook(id) {
			due = append(due, id)
		}
	}
	var errs []error
	for _, id := range due {
		if _, err := s.Refresh(ctx, id); err != nil {
			errs = append(errs, err)
		}
	}
	return len(due) > 0, errors.Join(errs...)
}

// listen reads what id's agent says it is doing and, when that is new, sets when
// to look. Only its state counts, and why it is blocked: the words beside them
// change many times in a turn, and each would be an event of its own.
func (s *Service) listen(id string) {
	report, _ := s.observer.program.Read(id)
	root, _ := report.Root()
	word := root.State + " " + root.Kind
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.entries[id]
	if !ok || e.heard == word {
		return
	}
	e.heard, e.lookAt, e.blockHeard = word, s.now(), time.Time{}
	if root.State != "" && root.SessionState() == domain.StateBlocked {
		e.blockHeard, e.lookAt = e.lookAt, e.lookAt.Add(BlockedConfirmAfter)
	}
}

// dueToLook reports whether to look at id now, once for each new word. A look
// while a command works on the session would be dropped, so it waits.
func (s *Service) dueToLook(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.entries[id]
	if !ok || e.working > 0 || e.lookAt.IsZero() || s.now().Before(e.lookAt) {
		return false
	}
	e.lookAt = time.Time{}
	return true
}

// ReportFirstPrompts is the poll loop's other job: for each session launched
// with no task, the first message the person typed into the agent, read off
// the agent's own transcript (never the PTY) and reported once as
// `prompt.first`, which is what the control plane names the session from.
//
// The session is marked reported only when the control plane acknowledges the
// message. Until then it is in flight, and not offered again by this process;
// a runner that ends first (an update, a reboot) offers it again, which the
// control plane absorbs (a named session is not renamed), where marking it
// earlier could lose it. One pass at a time, so two never both offer it.
func (s *Service) ReportFirstPrompts() {
	if s.transcripts == nil {
		return
	}
	s.prompting.Lock()
	defer s.prompting.Unlock()
	s.mu.Lock()
	publisher := s.publisher
	var waiting []domain.Session
	for id, session := range s.recordsLocked() {
		if session.AwaitsFirstPrompt() && !s.entries[id].prompting {
			waiting = append(waiting, session.Clone())
		}
	}
	s.mu.Unlock()
	for _, session := range waiting {
		reader := s.readersOf(session).Transcripts
		if reader == nil {
			continue
		}
		text := domain.FirstPromptText(reader.FirstPrompt(session.Agent, session.Launch.Conversation))
		if text == "" {
			continue
		}
		s.setPrompting(session.ID, true)
		if !publisher.FirstPrompt(session, text, func() { s.promptReported(session.ID) }) {
			s.setPrompting(session.ID, false)
		}
	}
}

func (s *Service) setPrompting(id string, prompting bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e, ok := s.entries[id]; ok {
		e.prompting = prompting
	}
}

// promptReported records that the control plane has a session's first
// message, so no pass offers it again, in this process or the next.
func (s *Service) promptReported(id string) {
	s.commit(id, func(cur domain.Session, known bool) (domain.Session, bool) {
		s.entries[id].prompting = false
		if !known || cur.PromptReported {
			return cur, false
		}
		cur.PromptReported = true
		return cur, true
	})
}

// BlockedConfirmAfter is how long an agent stays blocked before observe
// announces it once more. A state is announced when it changes, but the
// control plane takes a block as waiting on the person only from its second
// report (`session-group.policy.ts`), so that one screen cannot claim it: a
// blocked agent announced once would never come to wait on anyone. It is
// short because that second report is when the person is told; the session
// loop looks again this soon after it sees an agent block.
const BlockedConfirmAfter = 3 * time.Second

// confirmDueLocked reports whether a session seen in the same state again is
// a block to announce a second time now, and records it as confirmed. A
// block first seen in this process with no start recorded (one the runner
// restarted under) starts its clock here. Callers hold mu.
func (s *Service) confirmDueLocked(e *entry, state domain.State) bool {
	if state != domain.StateBlocked || e.confirmed {
		return false
	}
	if e.blockedSince.IsZero() {
		e.blockedSince = s.now()
		return false
	}
	if s.now().Sub(e.blockedSince) < BlockedConfirmAfter {
		return false
	}
	e.confirmed, e.blockedSince = true, time.Time{}
	return true
}

// NextConfirmation is how long until the earliest block still waiting to be
// announced a second time is due, and false when none is: when a loop that
// refreshes sessions should look again so a block is confirmed on time.
func (s *Service) NextConfirmation() (time.Duration, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var next time.Duration
	found := false
	for _, e := range s.entries {
		if e.blockedSince.IsZero() {
			continue
		}
		// A session closed or stopped by a command while blocked is never
		// looked at again, so its entry ends here.
		if !e.known || e.session.State != domain.StateBlocked {
			e.blockedSince = time.Time{}
			continue
		}
		due := max(BlockedConfirmAfter-s.now().Sub(e.blockedSince), 0)
		if !found || due < next {
			next, found = due, true
		}
	}
	return next, found
}

// observe applies what a refresh saw, as a compare-and-set against the record
// it read at revision seen. It writes nothing (no store, no revision, no
// `Updated`) when the session was written since, when a command is working
// on it, when it is already stopped or closed, or when what was seen is what
// is stored. Otherwise the change is applied to the current record, not to
// the refresh's copy, so a window opened meanwhile is kept, and announced.
func (s *Service) observe(session domain.Session, seen uint64, obs observation) domain.Session {
	state, loginURL := obs.state, obs.loginURL
	var confirm, stateChanged bool
	next, changed, publisher := s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
		e := s.entries[session.ID]
		switch {
		case !known:
			return session, false
		case !cur.State.Live(), e.rev != seen, e.working > 0:
			return cur, false
		case cur.State == state && (loginURL == "" || cur.LoginURL == loginURL) && sameWord(cur.Program, obs.program):
			confirm = s.confirmDueLocked(e, state)
			return cur, false
		}
		e.confirmed, e.blockedSince = false, time.Time{}
		if state == domain.StateBlocked {
			e.blockedSince = s.now()
			if cur.State != state && !e.blockHeard.IsZero() {
				e.blockedSince = e.blockHeard
			}
			// One the agent has said for that long is not a passing screen: its
			// confirmation goes with it, not a look later.
			confirm = s.confirmDueLocked(e, state)
		}
		stateChanged = cur.State != state
		cur.State = state
		if loginURL != "" {
			cur.LoginURL = loginURL
		}
		cur.Program = obs.program
		if stateChanged {
			// How long a session has been blocked is what moves it to
			// waiting-on-you; the agent rewording its message is not a new
			// state, so it does not restart that clock.
			cur.Updated = s.now().UTC()
		}
		return cur, true
	})
	if confirm {
		publisher.SessionChanged(next)
	}
	if !changed {
		return next
	}
	// Only a live session is ever observed, so a non-live state here is
	// the moment it ended.
	if !state.Live() {
		s.discardFiles(next.ID)
		s.watches.drop(next.ID)
	}
	publisher.SessionChanged(next)
	s.announced(next, stateChanged)
	return next
}
