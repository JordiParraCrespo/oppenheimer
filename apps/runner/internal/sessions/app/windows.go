package app

import (
	"context"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// WindowInput is what a window is opened with: no agent for a plain shell,
// or the coding agent to start in it and how, each of Model, Permission and
// Effort empty to take the session's own (windowLaunch). Prompt is the
// agent's first task, empty for none; like any launch's, it is never logged.
type WindowInput struct {
	Agent      domain.Agent
	Model      string
	Permission string
	Effort     string
	Prompt     string
}

// OpenWindow adds a tab where the agent runs: a plain shell, or with agent
// set a second coding agent started in the session's worktree. It holds the
// session like every command, so a refresh running meanwhile keeps the
// window (see observe).
//
// The second agent starts as the open chose (windowLaunch), the session's
// own launch filling in what it left out, with the first task it was given if
// any. It starts a conversation of its own, so it is launched with no
// conversation id, no first-task files, no server and no observer wrapper; window 0 stays the
// session's agent, the one its state is read from. An agent that would take
// the session's conversation over is refused (domain.Session.TakesSecond). A
// launch that fails takes its window with it.
func (s *Service) OpenWindow(ctx context.Context, id string, in WindowInput) (domain.Window, error) {
	agent := in.Agent
	if agent != "" && agent.Command() == "" {
		return domain.Window{}, domain.ErrInvalidInput.WithDetail("%q is not an agent a window can start", agent)
	}
	release, err := s.hold(ctx, id)
	if err != nil {
		return domain.Window{}, err
	}
	defer release()
	session, err := s.recorded(id)
	if err != nil {
		return domain.Window{}, err
	}
	if !session.State.Live() {
		return domain.Window{}, domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
	}
	if agent != "" && !session.TakesSecond(agent) {
		return domain.Window{}, domain.ErrInvalidInput.WithDetail(
			"a second %s in this worktree would take over the session's conversation", agent.CatalogID())
	}
	index, err := s.terminals.NewWindow(ctx, session.TmuxName(), session.Cwd(), agent.CatalogID())
	if err != nil {
		return domain.Window{}, err
	}
	window := domain.Window{Index: index, Name: "shell"}
	missing := false
	if agent != "" {
		if missing, err = s.launchInWindow(ctx, session, index, in); err != nil {
			_ = s.terminals.KillWindow(context.WithoutCancel(ctx), session.Target(index))
			return domain.Window{}, err
		}
		window.Name = agent.CatalogID()
	}
	window.Waiting = missing
	before := len(session.Windows)
	session.Windows = append(session.Windows, window)
	if missing {
		s.openInstallTab(ctx, &session)
	}
	opened := session.Windows[before:]
	s.changeWindows(id, func(cur []domain.Window) []domain.Window { return append(cur, opened...) })
	return window, nil
}

// launchInWindow starts in.Agent in one of session's windows, the way a
// create starts window 0's: its folder trusted, the agent's executable held
// still while it starts.
func (s *Service) launchInWindow(ctx context.Context, session domain.Session, index int, in WindowInput) (missing bool, err error) {
	agent := in.Agent
	launch := windowLaunch(session, in)
	s.decorate(&launch, agent, session, false)
	defer s.holdLaunch(ctx, session.ID, agent)()
	line, missing := s.commandLine(launch, agent, session.ID, index)
	return missing, s.terminals.Launch(ctx, session.Target(index), session.Cwd(), line)
}

// windowLaunch is how a window's agent starts: each choice the open made,
// and for each it did not, the session's own: its permission level always,
// its model and effort only for the session's own agent, since a model names
// one CLI's. A choice the agent has no spelling for is dropped by the
// catalog (Launch.Args), as it is at create, never a refusal.
func windowLaunch(session domain.Session, in WindowInput) domain.Launch {
	launch := domain.Launch{Permission: session.Launch.Permission}
	if in.Agent == session.Agent {
		launch.Model = session.Launch.Model
		launch.Effort = session.Launch.Effort
		launch.EffortIsLevel = session.Launch.EffortIsLevel
	}
	if in.Permission != "" {
		launch.Permission = in.Permission
	}
	if in.Model != "" {
		launch.Model = in.Model
	}
	// An effort chosen now is the CLI's own level name, as at create.
	if in.Effort != "" {
		launch.Effort, launch.EffortIsLevel = in.Effort, true
	}
	// The first task rides as the CLI's trailing positional, as window 0's
	// does. With no conversation named, the catalog still sends it: the
	// agent starts a conversation of its own with it.
	launch.Prompt = in.Prompt
	return launch
}

// Windows lists a live session's windows as tmux holds them now, and keeps
// the record in step: a shell whose user typed `exit` is gone from tmux
// without a word to the runner.
func (s *Service) Windows(ctx context.Context, id string) ([]domain.Window, error) {
	release, err := s.hold(ctx, id)
	if err != nil {
		return nil, err
	}
	defer release()
	session, err := s.recorded(id)
	if err != nil {
		return nil, err
	}
	if !session.State.Live() {
		return nil, domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
	}
	live, err := s.terminals.Windows(ctx, session.TmuxName())
	if err != nil {
		return nil, err
	}
	windows := domain.KeepWaiting(session.Windows, live)
	installs := map[int]string{}
	for i, w := range windows {
		if !w.Waiting {
			continue
		}
		command, ok := s.agentOf(session, w)
		if !ok {
			continue
		}
		started, _, install := s.agentStartedIn(session, w, command)
		if started {
			windows[i].Waiting = false
			continue
		}
		installs[w.Index] = install
	}
	if !slices.Equal(windows, session.Windows) {
		s.changeWindows(id, func([]domain.Window) []domain.Window { return slices.Clone(windows) })
	}
	for i, w := range windows {
		windows[i].Install = installs[w.Index]
	}
	return windows, nil
}

// CloseWindow closes a tab. Window 0 is the agent and is closed by closing
// the session, not by closing a tab.
func (s *Service) CloseWindow(ctx context.Context, id string, index int) error {
	release, err := s.hold(ctx, id)
	if err != nil {
		return err
	}
	defer release()
	session, err := s.recorded(id)
	if err != nil {
		return err
	}
	if index == 0 {
		return domain.ErrInvalidInput.WithDetail("window 0 is the agent; close the session instead")
	}
	if _, ok := session.Window(index); !ok {
		return domain.ErrNotFound.WithDetail("%v: %d", domain.ErrNoSuchWindow, index)
	}
	// Read tmux first: a shell whose user typed `exit` is gone from tmux but
	// still in the record, and killing it again is a tmux error that would
	// leave its tab in the console for good. Gone already is closed.
	live, err := s.terminals.Windows(ctx, session.TmuxName())
	if err != nil {
		return err
	}
	if slices.ContainsFunc(live, func(w domain.Window) bool { return w.Index == index }) {
		if err := s.terminals.KillWindow(ctx, session.Target(index)); err != nil {
			return err
		}
	}
	s.changeWindows(id, func(cur []domain.Window) []domain.Window {
		return slices.DeleteFunc(domain.KeepWaiting(cur, live), func(w domain.Window) bool { return w.Index == index })
	})
	return nil
}

// Attach opens a PTY onto one window. Several devices may attach to the same
// window; tmux sizes it to the writer that resized last. A read-only
// attachment watches: it is never the one that sizes the window.
func (s *Service) Attach(ctx context.Context, id string, window int, size Size, readOnly bool) (Attachment, error) {
	session, err := s.awaitAttachable(ctx, id)
	if err != nil {
		return nil, err
	}
	if _, ok := session.Window(window); !ok {
		return nil, domain.ErrNotFound.WithDetail("%v: %d", domain.ErrNoSuchWindow, window)
	}
	pty, err := s.terminals.Attach(ctx, session.Target(window), size, readOnly)
	if err != nil {
		return nil, err
	}
	// Someone watching keeps the session from stopping as idle (idle.go).
	return &watchedAttachment{Attachment: pty, release: s.presence.attach(id, s.now)}, nil
}

// WindowOpen reports whether a session's window still runs in tmux. One that
// cannot be asked about has not.
func (s *Service) WindowOpen(ctx context.Context, id string, window int) bool {
	session, err := s.recorded(id)
	if err != nil {
		return false
	}
	windows, err := s.terminals.Windows(ctx, session.TmuxName())
	return err == nil && slices.ContainsFunc(windows, func(w domain.Window) bool { return w.Index == window })
}

// Send types into a window, which is how the browser's keystrokes arrive
// while nothing is attached.
func (s *Service) Send(ctx context.Context, id string, window int, keys string) error {
	session, err := s.recorded(id)
	if err != nil {
		return err
	}
	if !session.State.Live() {
		return domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
	}
	if err := s.agentMissing(session, window); err != nil {
		return err
	}
	s.presence.touch(id, s.now())
	return s.terminals.SendKeys(ctx, session.Target(window), keys)
}

// PasteFile gives a window's program a file (an image, a PDF, text): it is
// written to the host and its path pasted into the window, as a drag-and-drop
// does in a local terminal — the agent reads its host's clipboard, never the
// browser's. The bytes must be the type they claim to be, the file is named by the command
// id (checked at the link, and refused by the store if it is not a plain
// name), and a paste that does not land takes its file with it.
func (s *Service) PasteFile(ctx context.Context, id string, window int, commandID, mediaType string, data []byte) (string, error) {
	session, err := s.recorded(id)
	if err != nil {
		return "", err
	}
	if !session.State.Live() {
		return "", domain.ErrNotRunning.WithDetail("session %s is %s", id, session.State)
	}
	if _, ok := session.Window(window); !ok {
		return "", domain.ErrNotFound.WithDetail("%v: %d", domain.ErrNoSuchWindow, window)
	}
	if err := s.agentMissing(session, window); err != nil {
		return "", err
	}
	if s.files == nil {
		return "", domain.ErrFile.WithDetail("this runner keeps no files")
	}
	ext, ok := domain.FileExtension(mediaType)
	if !ok {
		return "", domain.ErrFile.WithDetail("%q is not a type a session takes", mediaType)
	}
	if !domain.FileIs(data, mediaType) {
		return "", domain.ErrFile.WithDetail("the bytes are not %s", mediaType)
	}
	name := commandID + ext
	path, err := s.files.Save(session.ID, name, data)
	if err != nil {
		return "", domain.ErrFile.WithDetail("write the file: %v", err).WithCause(err)
	}
	// With a space after it, as a terminal puts after a file dropped on it:
	// the next path or the words would join it into another file's name.
	if err := s.terminals.Paste(ctx, session.Target(window), commandID, path+" "); err != nil {
		_ = s.files.Delete(session.ID, name)
		return "", err
	}
	return path, nil
}
