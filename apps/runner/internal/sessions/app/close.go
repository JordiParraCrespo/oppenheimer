package app

import (
	"context"
	"errors"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Stop ends the agent and the tmux session and leaves every checkout on disk,
// which is what Restart needs afterwards. It is not Close: nothing is pushed
// and nothing is removed.
func (s *Service) Stop(ctx context.Context, id string) (domain.Session, error) {
	release, err := s.holdToEnd(ctx, id)
	if err != nil {
		return domain.Session{}, err
	}
	defer release()
	if left, ok := s.leftUnfinished(id); ok {
		if err := s.endTerminal(ctx, left); err != nil {
			return domain.Session{}, err
		}
		return s.stoppedUnfinished(left), nil
	}
	session, err := s.recorded(id)
	if err != nil {
		return domain.Session{}, err
	}
	if !session.State.Live() {
		return session, nil
	}
	if err := s.endTerminal(ctx, session); err != nil {
		return domain.Session{}, err
	}
	return s.decide(session, domain.StateStopped, ""), nil
}

// stoppedUnfinished announces a session whose create was cut short as stopped.
// Its record stays, for Restart to finish and nothing else.
func (s *Service) stoppedUnfinished(left domain.Session) domain.Session {
	s.leave(stoppedCreate(left, true))
	left.State = domain.StateStopped
	s.announce(left)
	s.announced(left, true)
	return left
}

// stoppedCreate is left with Unfinished.Stopped set to stopped.
func stoppedCreate(left domain.Session, stopped bool) domain.Session {
	unfinished := *left.Unfinished
	unfinished.Stopped = stopped
	left.Unfinished = &unfinished
	return left
}

// CloseInput tunes what closing does.
type CloseInput struct {
	// Push publishes the branch before the worktree goes. The console's
	// Close does; a forced local cleanup may not.
	Push bool
	// Force removes a worktree with work in it that would be lost: uncommitted
	// changes, or a commit no push saves.
	Force bool
}

// Close ends a session: kill the tmux session, push the branch if asked, and
// remove the worktree and the session's folder. A dirty worktree is not a
// reason to refuse — it is reported, and the worktree is kept unless Force
// says otherwise. A folder session only loses its terminal: its folder is the
// person's, and nothing in it is pushed, checked or removed.
//
// A session with no record here only loses its terminal. One whose create was
// cut short, by this close, a stop before it or the end of an earlier runner,
// loses what the create had made, and is refused like any other when there is
// work in it.
func (s *Service) Close(ctx context.Context, id string, in CloseInput) (domain.Session, error) {
	return s.closeFor(ctx, id, "", in)
}

// closeFor is Close asked by account, or by the host itself with "": who
// hears of a session nobody has a record of (gone).
func (s *Service) closeFor(ctx context.Context, id, account string, in CloseInput) (domain.Session, error) {
	release, err := s.holdToEnd(ctx, id)
	if err != nil {
		return domain.Session{}, err
	}
	defer release()
	return s.closeHeld(ctx, id, account, in)
}

// closeHeld is closeFor for a caller that holds the session's turn.
func (s *Service) closeHeld(ctx context.Context, id, account string, in CloseInput) (domain.Session, error) {
	ctx = domain.WithSession(ctx, id)
	if left, ok := s.leftUnfinished(id); ok {
		if err := s.endTerminal(ctx, left); err != nil {
			return domain.Session{}, err
		}
		if err := s.removeUnfinished(ctx, left, in); err != nil {
			// It stays as a stop leaves it, for a restart or another close.
			s.stoppedUnfinished(left)
			return domain.Session{}, err
		}
		s.discardFiles(id)
		left.Unfinished = nil
		closed := s.decide(left, domain.StateClosed, "")
		s.announced(closed, true)
		return closed, nil
	}
	if up, err := s.forgottenUp(ctx, id); err != nil {
		return domain.Session{}, err
	} else if up {
		if err := s.endTerminal(ctx, domain.Session{ID: id}); err != nil {
			return domain.Session{}, err
		}
	}
	session, over, err := s.gone(ctx, id, account)
	if err != nil || over {
		return session, err
	}
	if err := s.endTerminal(ctx, session); err != nil {
		return domain.Session{}, err
	}
	return s.closePlace(ctx, session, in)
}

// gone answers a close or a restart for a session this host can no longer
// run, and over is true when it did: one it holds no record of (removed by
// hand, or a state that did not survive a reinstall), one closed here already
// (`runner sessions close`, or an answer the control plane never got), or one
// whose worktree or folder someone deleted. Each is closed, and announced as closed
// even when it already was, because that answer is what resolves the
// session's row: refusing would leave one nobody can delete or restart.
// Anything else is handed back for the caller to go on with. A session with
// no record is announced as account's, the one that asked.
func (s *Service) gone(ctx context.Context, id, account string) (session domain.Session, over bool, err error) {
	session, err = s.recorded(id)
	switch {
	case err != nil:
		if problem.From(err).Code != domain.ErrNotFound.Code {
			return domain.Session{}, false, err
		}
		session = domain.Session{ID: id, Owner: account, State: domain.StateClosed}
		s.announce(session)
		return session, true, nil
	case session.State == domain.StateClosed:
		s.announce(session)
		return session, true, nil
	}
	return s.placeGone(ctx, session)
}

// forgottenUp reports a session this host holds no record of (its map was
// damaged, say) whose terminal is still up.
func (s *Service) forgottenUp(ctx context.Context, id string) (bool, error) {
	if _, err := s.recorded(id); err == nil || problem.From(err).Code != domain.ErrNotFound.Code {
		return false, nil
	}
	if err := s.terminals.Available(ctx); err != nil {
		return false, nil //nolint:nilerr // no tmux means nothing is running
	}
	return s.terminalUp(ctx, domain.Session{ID: id})
}

// terminalUp reports session's own terminal up. It reads the list of names,
// since tmux takes a name that is not there for the start of another's.
func (s *Service) terminalUp(ctx context.Context, session domain.Session) (bool, error) {
	names, err := s.terminals.List(ctx)
	return slices.Contains(names, session.TmuxName()), err
}

// leftUnfinished is the session of a create an earlier runner, or this one as
// it was told to stop, did not finish; none while a create for it runs.
func (s *Service) leftUnfinished(id string) (domain.Session, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.entries[id]
	if !ok || e.creation != nil || e.unfinished == nil {
		return domain.Session{}, false
	}
	return e.unfinished.Clone(), true
}

// held is every session here to be ended: the recorded ones, and the ones
// left unfinished.
func (s *Service) held() []domain.Session {
	held := s.List()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, e := range s.entries {
		if e.unfinished != nil && e.creation == nil {
			held = append(held, e.unfinished.Clone())
		}
	}
	return held
}

// terminalEnded records that a session's terminal was ended with the rest of
// the host's. One left unfinished stays as it was, without its files.
func (s *Service) terminalEnded(session domain.Session) {
	switch session.State {
	case domain.StateClosed:
	case domain.StateCreating:
		s.discardFiles(session.ID)
	default:
		s.decide(session, domain.StateStopped, "")
	}
}

// leave saves the session of a create that is starting, so that whatever
// ends this runner, the next one can finish it. A save that fails is not
// worth failing the create for (commit).
func (s *Service) leave(session domain.Session) {
	left := session.Clone()
	s.editUnfinished(session.ID, &left)
}

// forget drops what leave saved, and the files that went with it.
func (s *Service) forget(id string) {
	s.editUnfinished(id, nil)
	s.discardFiles(id)
}

func (s *Service) editUnfinished(id string, left *domain.Session) {
	s.save.Lock()
	defer s.save.Unlock()
	s.mu.Lock()
	s.entryLocked(id).unfinished = left
	s.tidyLocked(id)
	snapshot := s.snapshotLocked()
	s.mu.Unlock()
	if s.store != nil {
		s.persist(snapshot)
	}
}

// announce publishes a session as it stands, whether or not it changed.
func (s *Service) announce(session domain.Session) {
	s.mu.Lock()
	publisher := s.publisher
	s.mu.Unlock()
	publisher.SessionChanged(session)
}

// Orphans are tmux sessions with our prefix that no session record claims —
// what a crash between `tmux new-session` and the first save leaves behind.
func (s *Service) Orphans(ctx context.Context) ([]string, error) {
	live, err := s.terminals.List(ctx)
	if err != nil {
		return nil, err
	}
	known := map[string]bool{}
	for _, session := range s.List() {
		known[session.TmuxName()] = true
	}
	s.mu.Lock()
	for _, e := range s.entries {
		if e.unfinished != nil {
			known[e.unfinished.TmuxName()] = true
		}
	}
	s.mu.Unlock()
	var orphans []string
	for _, name := range live {
		if len(name) > len(domain.Prefix) && name[:len(domain.Prefix)] == domain.Prefix && !known[name] {
			orphans = append(orphans, name)
		}
	}
	return orphans, nil
}

// Running names every tmux session this runner owns that is up right now —
// recorded sessions and orphans alike — without changing a single record:
// what `uninstall` refuses to leave running (see App.Uninstall). A host with no
// tmux has nothing running.
func (s *Service) Running(ctx context.Context) ([]string, error) {
	if err := s.terminals.Available(ctx); err != nil {
		return nil, nil //nolint:nilerr // no tmux means no sessions, which is the answer
	}
	live, err := s.terminals.List(ctx)
	if err != nil {
		return nil, err
	}
	var running []string
	for _, name := range live {
		if strings.HasPrefix(name, domain.Prefix) && len(name) > len(domain.Prefix) {
			running = append(running, name)
		}
	}
	sort.Strings(running)
	return running, nil
}

// EndAll kills every tmux session Running names and records the sessions it
// knows as stopped. Checkouts stay on disk: ending the agents is what
// `uninstall --force` and an unpaired host ask for, deleting someone's work
// is not.
func (s *Service) EndAll(ctx context.Context) ([]string, error) {
	running, err := s.Running(ctx)
	if err != nil {
		return nil, err
	}
	byTmux := map[string]domain.Session{}
	for _, session := range s.held() {
		byTmux[session.TmuxName()] = session
	}
	var ended []string
	var errs []error
	for _, name := range running {
		if err := s.terminals.Kill(ctx, name); err != nil {
			errs = append(errs, err)
			continue
		}
		ended = append(ended, name)
		if session, ok := byTmux[name]; ok {
			s.terminalEnded(session)
		}
	}
	// Their agents go with them: an uninstalled runner is not there to
	// come round for one that ignored its hangup.
	ids := map[string]bool{}
	for _, name := range ended {
		ids[strings.TrimPrefix(name, domain.Prefix)] = true
	}
	_ = s.endSessions(ctx, ids)
	return ended, errors.Join(errs...)
}

// WipeAll is EndAll, then a forced Close of every session not closed yet:
// nothing is pushed, uncommitted work is not a reason to keep a worktree, and
// each worktree and session folder goes. A folder session's folder is the
// person's and stays, as in any Close. It is what an owner who removes a host
// and asks for it to be cleaned up wants; nothing else deletes work like
// this. It answers the sessions it closed.
func (s *Service) WipeAll(ctx context.Context) ([]string, error) {
	if _, err := s.EndAll(ctx); err != nil {
		return nil, err
	}
	return s.closeWhere(ctx, func(domain.Session) bool { return true })
}

// EndWhere is EndAll for the recorded sessions match picks, and nothing
// else: one account's host removed ends that account's sessions, while
// the machine's other accounts, and any tmux session it does not recognise,
// keep running. It answers the tmux sessions it ended.
func (s *Service) EndWhere(ctx context.Context, match func(domain.Session) bool) ([]string, error) {
	if err := s.terminals.Available(ctx); err != nil {
		return nil, nil //nolint:nilerr // no tmux means no sessions, which is the answer
	}
	running, err := s.Running(ctx)
	if err != nil {
		return nil, err
	}
	live := map[string]bool{}
	for _, name := range running {
		live[name] = true
	}
	var ended []string
	var errs []error
	ids := map[string]bool{}
	for _, session := range s.held() {
		if !match(session) || !live[session.TmuxName()] {
			continue
		}
		if err := s.terminals.Kill(ctx, session.TmuxName()); err != nil {
			errs = append(errs, err)
			continue
		}
		ended = append(ended, session.TmuxName())
		ids[session.ID] = true
		s.terminalEnded(session)
	}
	_ = s.endSessions(ctx, ids)
	return ended, errors.Join(errs...)
}

// WipeWhere is WipeAll for the sessions match picks.
func (s *Service) WipeWhere(ctx context.Context, match func(domain.Session) bool) ([]string, error) {
	if _, err := s.EndWhere(ctx, match); err != nil {
		return nil, err
	}
	return s.closeWhere(ctx, match)
}

// wipeWait is how long a wipe waits for the command at work on one session. It
// goes on to the others then, and answers that this one is left: its caller
// tries again.
const wipeWait = 30 * time.Second

func (s *Service) closeSoon(ctx context.Context, id string) error {
	waiting, cancel := context.WithTimeout(ctx, wipeWait)
	defer cancel()
	release, err := s.holdToEnd(waiting, id)
	if err != nil {
		return err
	}
	defer release()
	_, err = s.closeHeld(ctx, id, "", CloseInput{Force: true})
	return err
}

func (s *Service) closeWhere(ctx context.Context, match func(domain.Session) bool) ([]string, error) {
	var closed []string
	var errs []error
	for _, session := range s.held() {
		if session.State == domain.StateClosed || !match(session) {
			continue
		}
		if err := s.closeSoon(ctx, session.ID); err != nil {
			errs = append(errs, err)
			continue
		}
		closed = append(closed, session.ID)
	}
	return closed, errors.Join(errs...)
}
