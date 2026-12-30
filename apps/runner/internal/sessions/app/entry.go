package app

import (
	"context"
	"fmt"
	"iter"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// entry is everything this process holds about one session. Its fields are
// read and written under Service.mu, turn aside.
type entry struct {
	// session is the record, and known whether there is one: a session whose
	// create has not landed has an entry and no record.
	session domain.Session
	known   bool
	// creation is the create still running. Get answers from it, so the
	// session is there — `creating`, with its checkout — for the credential
	// helper its own clone calls; and a second create for the same id joins
	// the first instead of racing it.
	creation *creation
	// unfinished is the session of a create that has not landed, as it is
	// saved: one running now, or one an earlier runner did not get to finish.
	// It is no session yet, so only a create, a restart (which finishes it)
	// and a close look here.
	unfinished *domain.Session

	// turn is held by the one command changing the session: whoever put the
	// token in. working counts that command and those waiting for it.
	turn    chan struct{}
	working int
	// ending counts the commands that came to end the session and have not yet
	// (Ending), and letLaunch, set while the one at work waits for its agent's
	// update (holdLaunch), ends that wait: nobody sits out an update for an
	// agent about to be killed.
	ending    int
	letLaunch context.CancelFunc
	// rev counts the writes to the session and the commands that worked on
	// it. A refresh reads a session, spends a few tmux calls looking at it and
	// only then writes what it saw: it keeps that write only if the revision
	// it read is still current and no command is at work, so a Stop or a Close
	// that landed in between is never overwritten by a live state read before
	// it. It is not persisted: it only orders writes within this process.
	rev uint64

	// confirmed is whether the session's blocked agent has been announced a
	// second time (see observe), and blockedSince when observe saw one not
	// confirmed yet start to wait: the confirmation's own clock, which a
	// window opened meanwhile does not move (it writes `Updated`).
	confirmed    bool
	blockedSince time.Time
	// heard is what the session's agent last said it is doing (listen), lookAt
	// when RefreshReported looks at it for that, zero for no more, and
	// blockHeard when an agent that says it is blocked began to.
	heard      string
	lookAt     time.Time
	blockHeard time.Time
	// decision is the id of the decision last reported for the session, ""
	// when its agent waits on none (reportDecision).
	decision string
	// prompting is whether the publisher took the session's first message and
	// the control plane has not acknowledged it yet, so it is not offered
	// twice.
	prompting bool
}

// entryLocked is id's entry, made when there is none. Callers hold mu, and
// let an entry they put nothing in go with tidyLocked.
func (s *Service) entryLocked(id string) *entry {
	e, ok := s.entries[id]
	if !ok {
		e = &entry{turn: make(chan struct{}, 1)}
		s.entries[id] = e
	}
	return e
}

// tidyLocked lets go of an entry that holds nothing. Callers hold mu.
func (s *Service) tidyLocked(id string) {
	if e, ok := s.entries[id]; ok && !e.known && e.creation == nil && e.unfinished == nil && e.working == 0 && e.ending == 0 {
		delete(s.entries, id)
	}
}

// recordLocked is id's record; false for a session with none. Callers hold
// mu, and clone what they keep past it.
func (s *Service) recordLocked(id string) (domain.Session, bool) {
	if e, ok := s.entries[id]; ok && e.known {
		return e.session, true
	}
	return domain.Session{}, false
}

// recordsLocked is every record. Callers hold mu for the whole walk, and
// clone what they keep past it.
func (s *Service) recordsLocked() iter.Seq2[string, domain.Session] {
	return func(yield func(string, domain.Session) bool) {
		for id, e := range s.entries {
			if e.known && !yield(id, e.session) {
				return
			}
		}
	}
}

// creationLocked is the create running for id, nil for none. Callers hold mu.
func (s *Service) creationLocked(id string) *creation {
	if e, ok := s.entries[id]; ok {
		return e.creation
	}
	return nil
}

// workingLocked is whether a command is changing id, or waiting to. Callers
// hold mu.
func (s *Service) workingLocked(id string) bool {
	e, ok := s.entries[id]
	return ok && e.working > 0
}

// hold gives the caller id's turn: the one right to change that session, which
// every command takes and holds until the returned release runs. It waits for
// the command before it, no longer than ctx. A session still being created is
// refused at once instead: its create may be minutes in a clone.
//
// What a refresh saw is dropped while a command has or awaits the turn.
//
// A command never takes a second session's turn while it holds one, so two
// commands cannot each wait for the other. A listener runs inside the turn
// (announced), so what it does to a session it does after returning.
// Reading, attaching and typing take no turn, and neither does an edit that
// is one commit.
func (s *Service) hold(ctx context.Context, id string) (release func(), err error) {
	s.mu.Lock()
	creating := s.creationLocked(id) != nil
	s.mu.Unlock()
	if creating {
		return nil, stillCreating(id)
	}
	return s.takeTurn(ctx, id)
}

// Ending says a command that ends the session has come, so that whatever is at
// work on it does not take the time it no longer needs: a create is cut short
// and left to be finished (Restart) or closed, and one that waits for its
// agent's update starts it at once. It holds for a create that begins later
// too, until done, which the caller runs once its command has.
func (s *Service) Ending(id string) (done func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.entryLocked(id)
	e.ending++
	if e.letLaunch != nil {
		e.letLaunch()
	}
	if e.creation != nil {
		e.creation.cut(errCut)
	}
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		e.ending--
		s.tidyLocked(id)
	}
}

// holdToEnd is hold for a command that ends the session. It waits for a
// create as for any other command, having cut it short.
func (s *Service) holdToEnd(ctx context.Context, id string) (release func(), err error) {
	defer s.Ending(id)()
	return s.takeTurn(ctx, id)
}

// takeTurn is hold for a command that may find a create running.
func (s *Service) takeTurn(ctx context.Context, id string) (release func(), err error) {
	s.mu.Lock()
	e := s.entryLocked(id)
	e.working++
	e.rev++
	s.mu.Unlock()

	select {
	case e.turn <- struct{}{}:
		return func() { <-e.turn; s.doneWorking(id, e) }, nil
	default:
	}
	select {
	case e.turn <- struct{}{}:
		return func() { <-e.turn; s.doneWorking(id, e) }, nil
	case <-ctx.Done():
		s.doneWorking(id, e)
		return nil, fmt.Errorf("another command was still working on session %s: %w", id, context.Cause(ctx))
	}
}

func (s *Service) doneWorking(id string, e *entry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e.working--
	e.rev++
	s.tidyLocked(id)
}

func stillCreating(id string) error {
	return domain.ErrNotRunning.WithDetail("session %q is still being created", id)
}
