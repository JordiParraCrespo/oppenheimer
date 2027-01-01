// Package fake is an in-memory tmux and an in-memory git: the default
// adapters in tests, so the session lifecycle can be exercised on a machine
// that has neither installed and without spawning a process per assertion.
//
// The adapters against the real tools live next door and are exercised by
// their own tests, which skip when the tool is missing.
package fake

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

var (
	_ app.Terminals       = (*Terminals)(nil)
	_ app.TerminalClients = (*Terminals)(nil)
	_ app.Worktrees       = (*Worktrees)(nil)
	_ app.Places          = (*Places)(nil)
)

// Terminals is an in-memory tmux server.
type Terminals struct {
	mu sync.Mutex
	// Missing makes Available fail, standing in for a host without tmux.
	Missing bool
	// Screens is the pane text Capture returns per target; set it to drive
	// the classifier.
	Screens map[string]string
	// Titles is the terminal title per target, the signal an agent sets
	// through an escape sequence.
	Titles map[string]string
	// Launches is what each window was last launched with.
	Launches map[string]Launched

	sessions map[string]*fakeSession
	// Attached counts live attachments.
	Attached int
	// ReadOnlyAttached counts the attaches that asked to only watch.
	ReadOnlyAttached int
	// Pastes is every text pasted, in order.
	Pastes []string
	// FailPaste makes the next paste fail, standing in for a window that
	// went away between the save and the paste.
	FailPaste bool
	// FailLaunch makes the next launch fail, standing in for an agent whose
	// window tmux could not respawn.
	FailLaunch bool
	// HostClients is the clients attached to each tmux session from the host
	// itself, which Clients answers.
	HostClients map[string]int
}

// Clients implements app.TerminalClients.
func (t *Terminals) Clients(context.Context) (map[string]int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return maps.Clone(t.HostClients), nil
}

// Files is app.Files in memory.
type Files struct {
	mu sync.Mutex
	// Saved is each session's files by name.
	Saved map[string]map[string][]byte
	// Discarded names the sessions whose files were dropped.
	Discarded []string
}

// NewFiles returns an empty file store.
func NewFiles() *Files { return &Files{Saved: map[string]map[string][]byte{}} }

// Save implements app.Files; the path is a fixed fake root.
func (i *Files) Save(sessionID, name string, data []byte) (string, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.Saved[sessionID] == nil {
		i.Saved[sessionID] = map[string][]byte{}
	}
	i.Saved[sessionID][name] = append([]byte(nil), data...)
	return "/home/jordi/.oppenheimer/images/" + sessionID + "/" + name, nil
}

// Delete implements app.Files.
func (i *Files) Delete(sessionID, name string) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	delete(i.Saved[sessionID], name)
	return nil
}

// Discard implements app.Files.
func (i *Files) Discard(sessionID string) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	delete(i.Saved, sessionID)
	i.Discarded = append(i.Discarded, sessionID)
	return nil
}

type fakeSession struct {
	dir     string
	command string
	env     map[string]string
	windows []domain.Window
	next    int
}

// NewTerminals returns an empty server.
func NewTerminals() *Terminals {
	return &Terminals{
		Screens:  map[string]string{},
		Titles:   map[string]string{},
		sessions: map[string]*fakeSession{},
	}
}

// Available implements app.Terminals.
func (t *Terminals) Available(context.Context) error {
	if t.Missing {
		return domain.ErrTmux.WithDetail("tmux is not installed in this test")
	}
	return nil
}

// Create implements app.Terminals.
func (t *Terminals) Create(_ context.Context, name, dir, command string, env map[string]string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if _, exists := t.sessions[name]; exists {
		return domain.ErrTmuxCommand.WithDetail("duplicate session %q", name)
	}
	t.sessions[name] = &fakeSession{
		dir: dir, command: command, env: env, next: 1,
		windows: []domain.Window{{Index: 0, Name: command, Agent: true}},
	}
	return nil
}

// NewWindow implements app.Terminals; an untitled window is named "shell".
func (t *Terminals) NewWindow(_ context.Context, name, dir, title string) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	session, ok := t.sessions[name]
	if !ok {
		return 0, domain.ErrTmuxCommand.WithDetail("no session %q", name)
	}
	if title == "" {
		title = "shell"
	}
	index := session.next
	session.next++
	session.windows = append(session.windows, domain.Window{Index: index, Name: title})
	session.dir = dir
	return index, nil
}

// KillWindow implements app.Terminals.
func (t *Terminals) KillWindow(_ context.Context, target string) error {
	name, index, err := splitTarget(target)
	if err != nil {
		return err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	session, ok := t.sessions[name]
	if !ok {
		return domain.ErrTmuxCommand.WithDetail("no session %q", name)
	}
	// tmux refuses a window that is not there, so a caller that kills one
	// already gone hears it here as it would on a host.
	if !slices.ContainsFunc(session.windows, func(w domain.Window) bool { return w.Index == index }) {
		return domain.ErrTmuxCommand.WithDetail("can't find window: %d", index)
	}
	kept := session.windows[:0]
	for _, w := range session.windows {
		if w.Index != index {
			kept = append(kept, w)
		}
	}
	session.windows = kept
	return nil
}

// Kill implements app.Terminals. Killing a session that is gone succeeds.
func (t *Terminals) Kill(_ context.Context, name string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.sessions, name)
	return nil
}

// List implements app.Terminals.
func (t *Terminals) List(context.Context) ([]string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	names := make([]string, 0, len(t.sessions))
	for name := range t.sessions {
		names = append(names, name)
	}
	sort.Strings(names)
	return names, nil
}

// Has implements app.Terminals.
func (t *Terminals) Has(_ context.Context, name string) (bool, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	_, ok := t.sessions[name]
	return ok, nil
}

// Capture implements app.Terminals.
func (t *Terminals) Capture(_ context.Context, target string) (app.Screen, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return app.Screen{Body: t.Screens[target], Title: t.Titles[target]}, nil
}

// CaptureBody implements app.Terminals.
func (t *Terminals) CaptureBody(_ context.Context, target string) (string, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.Screens[target], nil
}

// Panes implements app.Terminals: one pane per window, active, titled from
// Titles.
func (t *Terminals) Panes(context.Context) ([]app.Pane, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	var panes []app.Pane
	for name, session := range t.sessions {
		for _, w := range session.windows {
			target := fmt.Sprintf("%s:%d", name, w.Index)
			panes = append(panes, app.Pane{Session: name, Window: w.Index, Active: true, Title: t.Titles[target]})
		}
	}
	sort.Slice(panes, func(i, j int) bool {
		if panes[i].Session != panes[j].Session {
			return panes[i].Session < panes[j].Session
		}
		return panes[i].Window < panes[j].Window
	})
	return panes, nil
}

// Windows implements app.Terminals.
func (t *Terminals) Windows(_ context.Context, name string) ([]domain.Window, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	session, ok := t.sessions[name]
	if !ok {
		return nil, domain.ErrTmuxCommand.WithDetail("no session %q", name)
	}
	return append([]domain.Window(nil), session.windows...), nil
}

// SendKeys implements app.Terminals by appending to the screen.
func (t *Terminals) SendKeys(_ context.Context, target, keys string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.Screens[target] += keys
	return nil
}

// PressKeys implements app.Terminals by appending each key as `<name>`.
func (t *Terminals) PressKeys(_ context.Context, target string, keys []string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	for _, key := range keys {
		t.Screens[target] += "<" + key + ">"
	}
	return nil
}

// CaptureHistory implements app.Terminals: the fake keeps no scrollback and
// no colours.
func (t *Terminals) CaptureHistory(ctx context.Context, target string, _ int, _ bool) (string, error) {
	return t.CaptureBody(ctx, target)
}

// Launched is what a window was last launched with.
type Launched struct {
	Dir     string
	Command string
}

// Launch implements app.Terminals by recording the launch on the target.
func (t *Terminals) Launch(_ context.Context, target, dir, command string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.FailLaunch {
		t.FailLaunch = false
		return domain.ErrTmuxCommand.WithDetail("respawn-pane %q failed", target)
	}
	if t.Launches == nil {
		t.Launches = map[string]Launched{}
	}
	t.Launches[target] = Launched{Dir: dir, Command: command}
	return nil
}

// PastesSoFar is a copy of Pastes, safe to read while pastes are running.
func (t *Terminals) PastesSoFar() []string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return append([]string(nil), t.Pastes...)
}

// Paste implements app.Terminals by appending to the screen and recording
// the paste, so a test can tell it from typed keys.
func (t *Terminals) Paste(_ context.Context, target, _ string, text string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.FailPaste {
		t.FailPaste = false
		return domain.ErrTmuxCommand.WithDetail("no window %q", target)
	}
	t.Screens[target] += text
	t.Pastes = append(t.Pastes, text)
	return nil
}

// Attach implements app.Terminals with a pipe that records detaching.
func (t *Terminals) Attach(_ context.Context, target string, _ app.Size, readOnly bool) (app.Attachment, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	name, _, err := splitTarget(target)
	if err != nil {
		return nil, err
	}
	if _, ok := t.sessions[name]; !ok {
		return nil, domain.ErrTmuxCommand.WithDetail("no session %q", name)
	}
	t.Attached++
	if readOnly {
		t.ReadOnlyAttached++
	}
	return &attachment{server: t, screen: t.Screens[target]}, nil
}

// Env exposes the environment a session was created with.
func (t *Terminals) Env(name string) map[string]string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if session, ok := t.sessions[name]; ok {
		return session.env
	}
	return nil
}

// Dir exposes the directory a session was created in.
func (t *Terminals) Dir(name string) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if session, ok := t.sessions[name]; ok {
		return session.dir
	}
	return ""
}

// CommandOf exposes the command line a session's window 0 was started with.
func (t *Terminals) CommandOf(name string) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if session, ok := t.sessions[name]; ok {
		return session.command
	}
	return ""
}

type attachment struct {
	server *Terminals
	screen string
	read   int
	closed bool
}

func (a *attachment) Read(p []byte) (int, error) {
	if a.read >= len(a.screen) {
		return 0, errors.New("nothing more to read")
	}
	n := copy(p, a.screen[a.read:])
	a.read += n
	return n, nil
}

func (a *attachment) Write(p []byte) (int, error) { return len(p), nil }
func (a *attachment) Resize(app.Size) error       { return nil }
func (a *attachment) Redraw() error               { return nil }

func (a *attachment) Close() error {
	if a.closed {
		return nil
	}
	a.closed = true
	a.server.mu.Lock()
	defer a.server.mu.Unlock()
	a.server.Attached--
	return nil
}

// Worktrees is an in-memory git.
type Worktrees struct {
	mu sync.Mutex
	// Mirrors records the repositories whose stores have been made or
	// fetched, by full name.
	Mirrors map[string]int
	// Stores records the same by account, workspace and name,
	// `<account>/<workspace>/<owner>/<repo>`.
	Stores map[string]int
	// Paths records the worktrees that exist.
	Paths map[string]string
	// DirtyPaths makes Dirty answer true for a worktree.
	DirtyPaths map[string]bool
	// StrayPaths makes Stray answer true for a worktree, and StrayErr what it
	// fails with there.
	StrayPaths map[string]bool
	StrayErr   map[string]error
	// PushErr, when set, is what Push returns.
	PushErr error
	// EnsureErr, when set, is what Ensure returns: a clone that failed.
	EnsureErr error
	// Pushed records the branches that reached the remote.
	Pushed []string
	// PushedFor records the session each push was done for (domain.SessionOf),
	// which is whose token the credential helper asks for.
	PushedFor []string
	// Fetched records the ref each Ensure was asked to fetch, in order.
	Fetched []string
	// Changed is what Changes answers for a worktree, by path.
	Changed map[string]domain.CheckoutChanges
	// Patches is the patch Patch answers for a file, by worktree path and
	// file path; a file with none has no patch.
	Patches map[string]map[string]string
	// ChangesAsked records each Changes call, as `path base uncommitted`.
	ChangesAsked []string
	// CutFrom records the commit each new worktree was cut from, by path,
	// when Add was given one.
	CutFrom map[string]string
	// Heads is what Head answers for a worktree, by path; Add sets one.
	Heads map[string]string
}

// FetchedRefs is Fetched, read under the lock.
func (w *Worktrees) FetchedRefs() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]string(nil), w.Fetched...)
}

// NewWorktrees returns an empty git.
func NewWorktrees() *Worktrees {
	return &Worktrees{
		Mirrors: map[string]int{}, Stores: map[string]int{},
		Paths: map[string]string{}, DirtyPaths: map[string]bool{}, StrayPaths: map[string]bool{}, StrayErr: map[string]error{},
		CutFrom: map[string]string{}, Heads: map[string]string{},
	}
}

func storeKey(repo domain.Repository) string {
	return repo.Tenant.Account + "/" + repo.Tenant.Workspace + "/" + repo.FullName
}

// Ensure implements app.Worktrees.
func (w *Worktrees) Ensure(_ context.Context, repo domain.Repository, _, ref string) error {
	if err := repo.Validate(); err != nil {
		return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.EnsureErr != nil {
		return w.EnsureErr
	}
	w.Mirrors[repo.FullName]++
	w.Stores[storeKey(repo)]++
	w.Fetched = append(w.Fetched, ref)
	return nil
}

// Has implements app.Worktrees: a repository is on the host once Ensure ran
// for it in the same workspace.
func (w *Worktrees) Has(repo domain.Repository) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.Stores[storeKey(repo)] > 0
}

// Add implements app.Worktrees.
func (w *Worktrees) Add(_ context.Context, _ domain.Repository, path, branch, _, from string, _ bool) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, exists := w.Paths[path]; exists {
		return domain.ErrSessionExists.WithDetail("%s already exists", path)
	}
	w.Paths[path] = branch
	if from != "" {
		w.CutFrom[path] = from
	}
	// A new worktree is at a commit of its own until a test moves it.
	w.Heads[path] = fmt.Sprintf("%040x", len(w.Paths))
	return nil
}

// Head implements app.Worktrees.
func (w *Worktrees) Head(_ context.Context, path string) (string, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	head, ok := w.Heads[path]
	if !ok {
		return "", domain.ErrWorktree.WithDetail("%s has no HEAD", path)
	}
	return head, nil
}

// CutFromOf is the commit the worktree at path was cut from, read under the
// lock; empty when it was cut from its base branch.
func (w *Worktrees) CutFromOf(path string) string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.CutFrom[path]
}

// SetHead makes Head answer commit for the worktree at path.
func (w *Worktrees) SetHead(path, commit string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.Heads[path] = commit
}

// Remove implements app.Worktrees.
func (w *Worktrees) Remove(_ context.Context, _ domain.Repository, path string, force bool) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, there := w.Paths[path]; there && w.DirtyPaths[path] && !force {
		return domain.ErrWorktree.WithDetail("%s has uncommitted changes", path)
	}
	delete(w.Paths, path)
	return nil
}

// RemoveUnfinished implements app.Worktrees.
func (w *Worktrees) RemoveUnfinished(ctx context.Context, repo domain.Repository, path, _, _ string) error {
	if work, _ := w.Dirty(ctx, path); work {
		return domain.ErrHasWork
	}
	return w.Remove(ctx, repo, path, false)
}

// Exists implements app.Worktrees.
func (w *Worktrees) Exists(path string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	_, ok := w.Paths[path]
	return ok
}

// Dirty implements app.Worktrees.
func (w *Worktrees) Dirty(_ context.Context, path string) (bool, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.DirtyPaths[path], nil
}

// Stray implements app.Worktrees.
func (w *Worktrees) Stray(_ context.Context, path, _ string) (bool, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.StrayPaths[path], w.StrayErr[path]
}

// Changes implements app.Worktrees.
func (w *Worktrees) Changes(_ context.Context, path, baseBranch string, uncommitted bool, _ int) (domain.CheckoutChanges, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.ChangesAsked = append(w.ChangesAsked, fmt.Sprintf("%s %s %t", path, baseBranch, uncommitted))
	changed := w.Changed[path]
	changed.Files = slices.Clone(changed.Files)
	return changed, nil
}

// Patch implements app.Worktrees.
func (w *Worktrees) Patch(_ context.Context, path, _ string, file domain.ChangedFile, limit int) (string, bool, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	patch, ok := w.Patches[path][file.Path]
	if !ok || len(patch) > limit {
		return "", false, nil
	}
	return patch, true, nil
}

// Push implements app.Worktrees.
func (w *Worktrees) Push(ctx context.Context, _, branch string) (bool, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.PushErr != nil {
		return false, w.PushErr
	}
	w.Pushed = append(w.Pushed, branch)
	w.PushedFor = append(w.PushedFor, domain.SessionOf(ctx))
	return true, nil
}

// Places is app.Places in memory: session folders and their markers, and
// the folders on the "host" a folder session may run in.
type Places struct {
	mu sync.Mutex
	// Sessions is each session folder made, by path, with the session id its
	// marker names.
	Sessions map[string]string
	// Removed is every session folder removed, in order.
	Removed []string
	// Folders is what CheckFolder finds: true for a directory, false for a
	// file. A path missing here does not exist.
	Folders map[string]bool
	// Slugs is the workspace slug each made session folder recorded.
	Slugs map[string]string
}

// NewPlaces returns a host with no folders on it.
func NewPlaces() *Places {
	return &Places{Sessions: map[string]string{}, Folders: map[string]bool{}, Slugs: map[string]string{}}
}

// MakeSession implements app.Places.
func (p *Places) MakeSession(folder domain.SessionFolder) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if owner, ok := p.Sessions[folder.Dir]; ok && owner != folder.SessionID {
		return domain.ErrSessionExists.WithDetail("%s is session %s's", folder.Dir, owner)
	}
	p.Sessions[folder.Dir] = folder.SessionID
	p.Slugs[folder.Dir] = folder.WorkspaceSlug
	return nil
}

// RemoveSession implements app.Places.
func (p *Places) RemoveSession(dir, sessionID string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	owner, ok := p.Sessions[dir]
	if !ok {
		return nil
	}
	if owner != sessionID {
		return domain.ErrNotOurs
	}
	delete(p.Sessions, dir)
	p.Removed = append(p.Removed, dir)
	return nil
}

// CheckFolder implements app.Places.
func (p *Places) CheckFolder(path string) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	dir, ok := p.Folders[path]
	switch {
	case !ok:
		return domain.ErrNoSuchFolder
	case !dir:
		return domain.ErrNotADirectory
	}
	return nil
}

// Has reports a session folder still there, under the lock.
func (p *Places) Has(dir string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, ok := p.Sessions[dir]
	return ok
}

// SetFolder puts a folder (dir true), or a file, at path.
func (p *Places) SetFolder(path string, dir bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.Folders[path] = dir
}

// DeleteFolder takes path off the host.
func (p *Places) DeleteFolder(path string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	delete(p.Folders, path)
}

var _ app.Wrappers = (*Wrappers)(nil)

// Wrappers is a process table of `pty` wrappers in memory. It holds only
// what the real adapter would list, the runner's own: a process the runner
// did not start is never in it.
type Wrappers struct {
	mu      sync.Mutex
	running []app.Wrapper
	// Ended is every wrapper End was called for, in order.
	Ended []app.Wrapper
}

// NewWrappers returns a table with nothing running.
func NewWrappers() *Wrappers { return &Wrappers{} }

// Start puts a wrapper in the table.
func (w *Wrappers) Start(wrapper app.Wrapper) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.running = append(w.running, wrapper)
}

// Running implements app.Wrappers.
func (w *Wrappers) Running(context.Context) ([]app.Wrapper, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	return slices.Clone(w.running), nil
}

// End implements app.Wrappers: the wrapper leaves the table.
func (w *Wrappers) End(_ context.Context, wrapper app.Wrapper) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.running = slices.DeleteFunc(w.running, func(r app.Wrapper) bool { return r.Pid == wrapper.Pid })
	w.Ended = append(w.Ended, wrapper)
	return nil
}

// EndedSessions names the sessions of the wrappers ended, sorted.
func (w *Wrappers) EndedSessions() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	ids := make([]string, 0, len(w.Ended))
	for _, e := range w.Ended {
		ids = append(ids, e.SessionID)
	}
	sort.Strings(ids)
	return ids
}

func splitTarget(target string) (string, int, error) {
	name, index, found := strings.Cut(target, ":")
	if !found {
		return "", 0, domain.ErrTmuxCommand.WithDetail("%q is not a window target", target)
	}
	var n int
	if _, err := fmt.Sscanf(index, "%d", &n); err != nil {
		return "", 0, domain.ErrTmuxCommand.WithDetail("%q is not a window target", target)
	}
	return name, n, nil
}
