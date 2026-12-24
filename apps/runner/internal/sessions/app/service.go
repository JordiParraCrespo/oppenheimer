package app

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Options configure the session service.
type Options struct {
	Terminals  Terminals
	Worktrees  Worktrees
	Classifier Classifier
	Store      Store
	Publisher  Publisher
	// Files keeps the files (images, PDF, text) pasted into a session's prompt.
	Files Files
	// Places makes, checks and removes the folders sessions run in.
	Places Places
	// Layout is the work folder: where stores and sessions live on this host.
	Layout domain.Layout
	// Env is added to every session's tmux environment, inherited by every
	// window: what the git credential helper called from that shell needs to
	// know which session it is answering for.
	Env func(session domain.Session) map[string]string
	// Gate holds a launch while its agent is being updated; nil launches
	// at once.
	Gate LaunchGate
	// Trust marks a folder as one the agent may work in; nil leaves the
	// agent to ask.
	Trust Trust
	// ModelSettings puts a launch's model in the settings file of an agent
	// that takes none on its command line (ZCode); nil leaves the agent on
	// the model it had.
	ModelSettings ModelSettings
	// Transcripts reads a session's first message off the agent's own
	// transcript, for a session launched with no task, a teleported
	// session's conversation and an agent's open question; nil reports
	// none. The chat and transcript pages are Conversations'.
	Transcripts Transcripts
	// StatusLine is the command a Claude Code session runs for its status
	// line (`domain.Launch.StatusLine`): given the session whose window-0
	// agent it is, a line that also reports which conversation that agent
	// is in (Transcripts.CurrentConversation); given "", one for an agent
	// in another window, which reports none. Nil, or an empty command,
	// leaves the CLI's own.
	StatusLine func(session string) string
	// RemoteControl says whether Claude Code sessions here are reachable
	// from the Claude app too (`runner remote-control`), read at each launch
	// so a switch applies from the next one; nil is off.
	RemoteControl func() bool
	// Tools is the command of the runner's MCP server for a session's agent,
	// registered with each agent that takes one at launch
	// (`domain.Launch.Tools`); nil, or an empty command, registers none.
	Tools func(session string) []string
	// OwnInstructions keeps what the person told an agent that a launch
	// would replace; nil keeps nothing.
	OwnInstructions OwnInstructions
	// FreePort finds a loopback port nothing listens on, for the local API
	// of an agent that keeps its conversation behind one (OpenCode); nil
	// launches it without one, and its session has no chat view.
	FreePort func() (int, error)
	// ProgramStatus keeps what an agent reports through OSC 7501; nil reads
	// the screen alone.
	ProgramStatus ProgramStatus
	// Wrappers finds and ends the wrapper processes the agents run under,
	// so an agent that ignores its hangup does not outlive its session; nil
	// leaves it to tmux's hangup alone.
	Wrappers Wrappers
	// Clients counts who is attached to each tmux session, the host's own
	// clients included, which keeps a session someone watches from stopping
	// as idle; nil counts only the attaches this service made.
	Clients TerminalClients
	// AgentOnHost says whether an agent's executable, by its catalog
	// command, is on this host, and the command that installs it ("" when
	// the runner installs nothing for it). A missing one is launched as
	// domain.MissingAgentCommandLine. Nil takes every agent as there.
	AgentOnHost func(command string) (installed bool, install string)
	// AgentReady is the command a missing agent's window asks, every few
	// seconds, whether to start it yet (domain.MissingAgentCommandLine): it
	// prints where the agent is once it is there and nothing installs or
	// updates it. Nil leaves the window to look for it on its own.
	AgentReady func(command string) []string
	// Readers, when set, answers an account's own AccountReaders, true for
	// an account whose agents have homes of their own; false (or a nil
	// Readers) is the adapters above, over the system homes.
	Readers func(account string) (AccountReaders, bool)
	// AgentStarted is where a missing agent's window says it has handed off
	// to the agent. Nil takes the agent on the host as started.
	AgentStarted AgentHandoffs
	// Rebooted says the host started after the session map was last
	// saved: every session it holds as live was lost to that reboot, and a
	// kept one is brought back (RecoverKept).
	Rebooted bool
	Now      func() time.Time
}

// Service is the session lifecycle.
type Service struct {
	mu sync.Mutex
	// save serialises writes to the store: two goroutines that both took a
	// snapshot could otherwise write them in the opposite order and leave
	// the older one on disk.
	save sync.Mutex
	// prompting runs one ReportFirstPrompts pass at a time. inFlight, under
	// mu, holds the sessions whose first message the publisher took and the
	// control plane has not acknowledged yet, so it is not offered twice.
	prompting sync.Mutex
	inFlight  map[string]bool
	sessions  map[string]domain.Session
	// creating holds each create still running, keyed by session id. Get
	// answers from it, so the session is there — `creating`, with its
	// checkout — for the credential helper its own clone calls; and a second
	// create for the same id joins the first instead of racing it.
	creating map[string]*creation
	// unfinished, under mu, holds the session of each create that has not
	// landed, as it is saved: one running now, and one an earlier runner did
	// not get to finish. Those are no sessions yet, so only a create, a
	// restart (which finishes it) and a close look here.
	unfinished map[string]domain.Session
	// revs counts the writes to each session, and busy the commands still
	// working on one, both under mu. A refresh reads a session, spends a few
	// tmux calls looking at it and only then writes what it saw: it keeps
	// that write only if the revision it read is still current and no
	// command is in flight, so a Stop or a Close that landed in between is
	// never overwritten by a live state read before it. Neither is
	// persisted: they only order writes within this process.
	revs map[string]uint64
	busy map[string]int
	// confirmed, under mu, holds the sessions whose blocked agent has been
	// announced a second time (see observe).
	confirmed map[string]bool
	// blockedSince, under mu, is when observe saw each blocked agent that is
	// not confirmed yet start to wait: the confirmation's own clock, which a
	// window opened meanwhile does not move (it writes `Updated`).
	blockedSince map[string]time.Time
	// decisions, under mu, is the id of the decision last reported for each
	// session whose agent waits on one (reportDecision).
	decisions map[string]string
	// listeners, under mu, hear each change after it is written (Listen).
	listeners []Listener
	// keeper holds the kept sessions a reboot stopped (keep.go).
	keeper *keeper
	// observer says what an agent is doing: its own word, or its screen
	// (observer.go).
	observer observer
	// presence is who is looking at each session, for the idle stop
	// (idle.go).
	presence *presence
	// watches is each session's terminal watches (watches.go).
	watches       *watchBook
	terminals     Terminals
	worktrees     Worktrees
	store         Store
	publisher     Publisher
	files         Files
	places        Places
	layout        domain.Layout
	env           func(domain.Session) map[string]string
	gate          LaunchGate
	trust         Trust
	modelSettings ModelSettings
	transcripts   Transcripts
	statusLines   func(session string) string
	remoteControl func() bool
	tools         func(session string) []string
	own           OwnInstructions
	freePort      func() (int, error)
	wrappers      Wrappers
	clients       TerminalClients
	agentOnHost   func(command string) (installed bool, install string)
	agentReady    func(command string) []string
	agentStarted  AgentHandoffs
	readers       func(account string) (AccountReaders, bool)
	now           func() time.Time
	// usage is what ReportUsage last sent of each session (usage.go).
	usage usageReports
}

// New builds the service and loads the session map from disk.
func New(opts Options) (*Service, error) {
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	publisher := opts.Publisher
	if publisher == nil {
		publisher = NopPublisher{}
	}
	env := opts.Env
	if env == nil {
		env = func(domain.Session) map[string]string { return nil }
	}
	s := &Service{
		sessions: map[string]domain.Session{}, creating: map[string]*creation{}, unfinished: map[string]domain.Session{},
		revs: map[string]uint64{}, busy: map[string]int{}, inFlight: map[string]bool{}, confirmed: map[string]bool{}, blockedSince: map[string]time.Time{}, decisions: map[string]string{},
		keeper: newKeeper(), observer: observer{classifier: opts.Classifier, program: opts.ProgramStatus},
		watches: newWatchBook(), presence: newPresence(),
		terminals: opts.Terminals, worktrees: opts.Worktrees,
		store: opts.Store, publisher: publisher,
		files: opts.Files, places: opts.Places, layout: opts.Layout, env: env, gate: opts.Gate, trust: opts.Trust,
		modelSettings: opts.ModelSettings,
		transcripts:   opts.Transcripts, statusLines: opts.StatusLine, remoteControl: opts.RemoteControl, tools: opts.Tools, own: opts.OwnInstructions, freePort: opts.FreePort, wrappers: opts.Wrappers, clients: opts.Clients, agentOnHost: opts.AgentOnHost, agentReady: opts.AgentReady, agentStarted: opts.AgentStarted, readers: opts.Readers, now: now,
	}
	if opts.Store != nil {
		loaded, err := opts.Store.Load()
		if err != nil {
			return nil, domain.ErrNotFound.WithDetail("read the session map: %v", err).WithCause(err)
		}
		for _, session := range loaded {
			// A record with no place was made on the work folder's first
			// layout, which this runner does not read (there is no migration).
			if session.Place == "" {
				continue
			}
			if session.State == domain.StateCreating {
				if session.Unfinished != nil {
					s.unfinished[session.ID] = session.Clone()
				}
				continue
			}
			s.sessions[session.ID] = session.Clone()
			if opts.Rebooted && session.Keep && session.State.Live() {
				s.keeper.lose(session.ID)
			}
		}
	}
	return s, nil
}

// SetPublisher swaps the publisher after construction: the link that
// forwards state changes is built after the service, by the composition
// root, and until it exists the service publishes to nobody.
func (s *Service) SetPublisher(publisher Publisher) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if publisher == nil {
		publisher = NopPublisher{}
	}
	s.publisher = publisher
}

// List returns every session this runner knows, newest first.
func (s *Service) List() []domain.Session {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]domain.Session, 0, len(s.sessions))
	for _, session := range s.sessions {
		out = append(out, session.Clone())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Created.After(out[j].Created) })
	return out
}

// Get returns one session: a recorded one, or one whose create is still
// running, as `creating`.
func (s *Service) Get(id string) (domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[id]
	if !ok {
		if running, creating := s.creating[id]; creating {
			return running.session.Clone(), nil
		}
		return domain.Session{}, domain.ErrNotFound.WithDetail("no session %q on this host", id)
	}
	return session.Clone(), nil
}

// recorded is a session every operation but Get may act on: one whose create
// has landed. A session still being created has no tmux session and maybe no
// worktree to act on yet.
func (s *Service) recorded(id string) (domain.Session, error) {
	session, _, err := s.recordedAt(id)
	return session, err
}

// recordedAt is recorded plus the revision the copy was taken at, which is
// what observe compares against.
func (s *Service) recordedAt(id string) (domain.Session, uint64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if session, ok := s.sessions[id]; ok {
		return session.Clone(), s.revs[id], nil
	}
	if _, creating := s.creating[id]; creating {
		return domain.Session{}, 0, domain.ErrNotRunning.WithDetail("session %q is still being created", id)
	}
	return domain.Session{}, 0, domain.ErrNotFound.WithDetail("no session %q on this host", id)
}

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
	defer s.hold(id)()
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
	session.Windows = append(session.Windows, window)
	if missing {
		s.openInstallTab(ctx, &session)
	}
	session.Updated = s.now().UTC()
	s.record(session)
	return window, nil
}

// launchInWindow starts in.Agent in one of session's windows, the way a
// create starts window 0's: its folder trusted, the agent's executable held
// still while it starts.
func (s *Service) launchInWindow(ctx context.Context, session domain.Session, index int, in WindowInput) (missing bool, err error) {
	agent := in.Agent
	launch := windowLaunch(session, in)
	s.decorate(&launch, agent, session, false)
	defer s.holdLaunch(ctx, agent)()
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
	defer s.hold(id)()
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
		session.Windows = slices.Clone(windows)
		session.Updated = s.now().UTC()
		s.record(session)
	}
	for i, w := range windows {
		windows[i].Install = installs[w.Index]
	}
	return windows, nil
}

// CloseWindow closes a tab. Window 0 is the agent and is closed by closing
// the session, not by closing a tab.
func (s *Service) CloseWindow(ctx context.Context, id string, index int) error {
	defer s.hold(id)()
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
	session.Windows = slices.DeleteFunc(domain.KeepWaiting(session.Windows, live), func(w domain.Window) bool { return w.Index == index })
	session.Updated = s.now().UTC()
	s.record(session)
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

// agentServer is where the session's agent serves its conversation from
// this launch on: a fresh port and password each time, since the last port
// may be another process's by now, keeping when the session first launched
// (previous, nil on a create). None for an agent that serves nothing, or when
// no port could be found: the agent then runs as it always did, without a
// chat view.
func (s *Service) agentServer(agent domain.Agent, previous *domain.AgentServer, directory string) *domain.AgentServer {
	if !agent.ServesConversation() || s.freePort == nil {
		return nil
	}
	port, err := s.freePort()
	if err != nil {
		return nil
	}
	since := s.now().UnixMilli()
	if previous != nil && previous.Since != 0 {
		since = previous.Since
	}
	server, err := domain.NewAgentServer(port, since, directory)
	if err != nil {
		return nil
	}
	if previous != nil {
		server.Conversation = previous.Conversation
	}
	return &server
}

// sessionEnv is the session's tmux environment: the host's (Options.Env)
// and, for an agent that serves its conversation, its API's credentials,
// which must stay off the launch command line (domain.Launch.ServerEnv).
func (s *Service) sessionEnv(session domain.Session) map[string]string {
	env := s.env(session)
	server := session.Launch.ServerEnv(session.Agent)
	if len(server) == 0 {
		return env
	}
	merged := make(map[string]string, len(env)+len(server))
	for name, value := range env {
		merged[name] = value
	}
	for name, value := range server {
		merged[name] = value
	}
	return merged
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
	if err := s.terminals.Paste(ctx, session.Target(window), commandID, path); err != nil {
		_ = s.files.Delete(session.ID, name)
		return "", err
	}
	return path, nil
}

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
	for id, session := range s.sessions {
		if session.State.Live() {
			live = append(live, seen{session: session.Clone(), rev: s.revs[id]})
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
	for id, session := range s.sessions {
		if session.AwaitsFirstPrompt() && !s.inFlight[id] {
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
		s.mu.Lock()
		s.inFlight[session.ID] = true
		s.mu.Unlock()
		if !publisher.FirstPrompt(session, text, func() { s.promptReported(session.ID) }) {
			s.mu.Lock()
			delete(s.inFlight, session.ID)
			s.mu.Unlock()
		}
	}
}

// brief hands agent's launch in session the session note, the runner's MCP
// server for the session, and what the person already told the agent where
// a launch would replace it; each agent takes them its own way
// (domain/briefing.go).
func (s *Service) brief(launch *domain.Launch, agent domain.Agent, session domain.Session) {
	launch.Note = session.Note()
	if s.tools != nil {
		launch.Tools = s.tools(session.ID)
	}
	if own := s.readersOf(session).OwnInstructions; own != nil {
		launch.OwnInstructions = own.OwnInstructions(agent, session.Cwd())
	}
}

// statusLine is the status line command for window 0's agent of session,
// or for another window's with "", or "" when the runner draws none.
func (s *Service) statusLine(session string) string {
	if s.statusLines == nil {
		return ""
	}
	return s.statusLines(session)
}

// decorate sets what this host adds to a launch of agent in one of
// session's windows, and trusts its folder: the briefing, and the status
// line for every window. Only window 0's agent is the session's own: its
// status line names the session, it runs under the observer's wrapper, and
// it registers with Remote Control. Another window's status line names no
// session, so a second Claude's figures never reach the session's chat and
// its conversation never becomes the session's; it gets no wrapper, and no
// Remote Control, which would register the session twice.
func (s *Service) decorate(launch *domain.Launch, agent domain.Agent, session domain.Session, windowZero bool) {
	if windowZero {
		launch.StatusLine = s.statusLine(session.ID)
		launch.RemoteControl = s.remoteControlName(session)
		launch.Wrap = s.observer.wrap(session.ID)
	} else {
		launch.StatusLine = s.statusLine("")
	}
	s.brief(launch, agent, session)
	s.trustFolder(session, agent, session.Cwd())
	s.setModel(session, *launch, agent)
}

// remoteControlName is the name window 0's agent of session registers with
// Remote Control: the session's name on this host (`<repository>/<slug>`;
// the console's title is the control plane's), else its id; "" when the
// host's switch is off. A name that would read as a flag is not given.
func (s *Service) remoteControlName(session domain.Session) string {
	if s.remoteControl == nil || !s.remoteControl() {
		return ""
	}
	if name := strings.TrimSpace(session.Name); name != "" && !strings.HasPrefix(name, "-") {
		return name
	}
	return session.ID
}

// promptReported records that the control plane has a session's first
// message, so no pass offers it again, in this process or the next.
func (s *Service) promptReported(id string) {
	s.commit(id, func(cur domain.Session, known bool) (domain.Session, bool) {
		delete(s.inFlight, id)
		if !known || cur.PromptReported {
			return cur, false
		}
		cur.PromptReported = true
		return cur, true
	})
}

// Restart recreates window 0 where the session ran: its checkout, or its
// folder. It is the Restart button on a session that stopped when the host
// rebooted.
//
// One whose create an earlier runner did not get to finish is finished
// instead: its agent never started, so there is no conversation to reopen and
// its first task is still to be given.
func (s *Service) Restart(ctx context.Context, id string) (domain.Session, error) {
	defer s.hold(id)()
	if left, ok := s.leftUnfinished(id); ok {
		return s.finish(ctx, left)
	}
	if up, err := s.forgottenUp(ctx, id); err != nil {
		return domain.Session{}, err
	} else if up {
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"this host lost its record of session %s, and its agent is still running in tmux; close the session to end it", id)
	}
	session, over, err := s.gone(ctx, id, "")
	if err != nil {
		return domain.Session{}, err
	}
	if over {
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"session %s is closed; where it ran is gone from this host", id)
	}
	if alive, err := s.terminals.Has(ctx, session.TmuxName()); err != nil {
		return domain.Session{}, err
	} else if alive {
		return session, nil
	}
	// A restart continues the conversation rather than starting a second one.
	//
	// Two reasons, and either alone would be enough. The agent keeps the
	// transcript, so reopening it is what the person pressing Restart means:
	// the pane came back, not the work. And the id that names it was already
	// used at create — `claude --session-id` refuses an id that exists — so
	// replaying the create arguments would simply fail.
	//
	// Resuming also drops the stored first task, which is right: the
	// conversation already holds it, and sending it again would ask for the
	// same work twice.
	//
	// The conversation is the one the agent was last in, which a `/clear`
	// or a `/resume` since the launch made another than the one it opened,
	// even when the poll loop has not kept it yet (FindReportedConversations).
	if moved := s.movedConversation(session); moved != "" {
		session.Launch.Conversation = moved
	}
	session.Launch.Server = s.agentServer(session.Agent, session.Launch.Server, session.Cwd())
	// `--continue` may reopen a teleported conversation under a name of its
	// own, so it is looked for again from now (FindTeleported).
	if session.Launch.Teleport != "" {
		session.Launch.Conversation = ""
		session.Launch.TeleportSince = s.now().UTC()
	}
	launch := session.Launch
	launch.Resume = true
	if reader := s.readersOf(session).Transcripts; reader != nil {
		launch.Saved = reader.SavedConversation(session)
	}
	s.decorate(&launch, session.Agent, session, true)
	release := s.holdLaunch(ctx, session.Agent)
	line, missing := s.commandLine(launch, session.Agent, session.ID, 0)
	err = s.terminals.Create(ctx, session.TmuxName(), session.Cwd(), line, s.sessionEnv(session))
	release()
	if err != nil {
		return domain.Session{}, err
	}
	session.Windows = []domain.Window{{Index: 0, Name: string(session.Agent), Agent: true, Waiting: missing}}
	if missing {
		s.openInstallTab(ctx, &session)
	}
	if session = s.decide(session, domain.StateStarting, ""); session.State == domain.StateClosed {
		return domain.Session{}, errors.Join(
			domain.ErrNotRunning.WithDetail("session %s was closed while it restarted", id), s.endTerminal(ctx, session))
	}
	return session, nil
}

// Stop ends the agent and the tmux session and leaves every checkout on disk,
// which is what Restart needs afterwards. It is not Close: nothing is pushed
// and nothing is removed.
func (s *Service) Stop(ctx context.Context, id string) (domain.Session, error) {
	defer s.hold(id)()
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

// CloseInput tunes what closing does.
type CloseInput struct {
	// Push publishes the branch before the worktree goes. The console's
	// Close does; a forced local cleanup may not.
	Push bool
	// Force removes a worktree with uncommitted changes.
	Force bool
}

// Close ends a session: kill the tmux session, push the branch if asked, and
// remove the worktree and the session's folder. A dirty worktree is not a
// reason to refuse — it is reported, and the worktree is kept unless Force
// says otherwise. A folder session only loses its terminal: its folder is the
// person's, and nothing in it is pushed, checked or removed.
//
// A session with no record here only loses its terminal, and so does one
// whose create was never finished unless Force: what is on disk is left
// there, since nothing says it is not work.
func (s *Service) Close(ctx context.Context, id string, in CloseInput) (domain.Session, error) {
	return s.closeFor(ctx, id, "", in)
}

// closeFor is Close asked by account, or by the host itself with "": who
// hears of a session nobody has a record of (gone).
func (s *Service) closeFor(ctx context.Context, id, account string, in CloseInput) (domain.Session, error) {
	defer s.hold(id)()
	ctx = domain.WithSession(ctx, id)
	if left, ok := s.leftUnfinished(id); ok {
		if err := s.endTerminal(ctx, left); err != nil {
			return domain.Session{}, err
		}
		if in.Force {
			if err := s.removeUnfinished(ctx, left); err != nil {
				return domain.Session{}, err
			}
		}
		s.discardFiles(id)
		left.Unfinished = nil
		return s.decide(left, domain.StateClosed, ""), nil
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
	if _, running := s.creating[id]; running {
		return domain.Session{}, false
	}
	left, ok := s.unfinished[id]
	return left.Clone(), ok
}

// held is every session here to be ended: the recorded ones, and the ones
// left unfinished.
func (s *Service) held() []domain.Session {
	held := s.List()
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, left := range s.unfinished {
		if _, running := s.creating[id]; !running {
			held = append(held, left.Clone())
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
	s.editUnfinished(func() { s.unfinished[session.ID] = session.Clone() })
}

// forget drops what leave saved, and the files that went with it.
func (s *Service) forget(id string) {
	s.editUnfinished(func() { delete(s.unfinished, id) })
	s.discardFiles(id)
}

func (s *Service) editUnfinished(edit func()) {
	s.save.Lock()
	defer s.save.Unlock()
	s.mu.Lock()
	edit()
	snapshot := s.snapshotLocked()
	s.mu.Unlock()
	if s.store != nil {
		_ = s.store.Save(snapshot)
	}
}

// announce publishes a session as it stands, whether or not it changed.
func (s *Service) announce(session domain.Session) {
	s.mu.Lock()
	publisher := s.publisher
	s.mu.Unlock()
	publisher.SessionChanged(session)
}

// Adopt reconciles with the tmux server after a restart: sessions whose tmux
// session is still there are taken back over, the rest are marked stopped.
// Nothing is killed here — an orphan is only ever a session this runner
// created, and deciding to kill one is the control plane's call, not a
// side effect of booting.
func (s *Service) Adopt(ctx context.Context) ([]domain.Session, error) {
	if err := s.terminals.Available(ctx); err != nil {
		return nil, err
	}
	live, err := s.terminals.List(ctx)
	if err != nil {
		return nil, err
	}
	running := map[string]bool{}
	for _, name := range live {
		running[name] = true
	}

	var adopted []domain.Session
	for _, session := range s.List() {
		if session.State == domain.StateClosed {
			continue
		}
		if !running[session.TmuxName()] {
			s.decide(session, domain.StateStopped, "")
			continue
		}
		if windows, err := s.terminals.Windows(ctx, session.TmuxName()); err == nil && len(windows) > 0 {
			session.Windows = domain.KeepWaiting(session.Windows, windows)
		}
		adopted = append(adopted, s.decide(session, domain.StateUnknown, session.LoginURL))
	}
	return adopted, nil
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
	for _, session := range s.unfinished {
		known[session.TmuxName()] = true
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

func (s *Service) closeWhere(ctx context.Context, match func(domain.Session) bool) ([]string, error) {
	var closed []string
	var errs []error
	for _, session := range s.held() {
		if session.State == domain.StateClosed || !match(session) {
			continue
		}
		if _, err := s.Close(ctx, session.ID, CloseInput{Force: true}); err != nil {
			errs = append(errs, err)
			continue
		}
		closed = append(closed, session.ID)
	}
	return closed, errors.Join(errs...)
}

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
func (s *Service) confirmDueLocked(id string, state domain.State) bool {
	if state != domain.StateBlocked || s.confirmed[id] {
		return false
	}
	since, ok := s.blockedSince[id]
	if !ok {
		s.blockedSince[id] = s.now()
		return false
	}
	if s.now().Sub(since) < BlockedConfirmAfter {
		return false
	}
	s.confirmed[id] = true
	delete(s.blockedSince, id)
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
	for id, since := range s.blockedSince {
		// A session closed or stopped by a command while blocked is never
		// looked at again, so its entry ends here.
		if cur, ok := s.sessions[id]; !ok || cur.State != domain.StateBlocked {
			delete(s.blockedSince, id)
			continue
		}
		due := max(BlockedConfirmAfter-s.now().Sub(since), 0)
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
		switch {
		case !known:
			return session, false
		case !cur.State.Live(), s.revs[session.ID] != seen, s.busy[session.ID] > 0:
			return cur, false
		case cur.State == state && (loginURL == "" || cur.LoginURL == loginURL) && sameWord(cur.Program, obs.program):
			confirm = s.confirmDueLocked(session.ID, state)
			return cur, false
		}
		delete(s.confirmed, session.ID)
		delete(s.blockedSince, session.ID)
		if state == domain.StateBlocked {
			s.blockedSince[session.ID] = s.now()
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

// commandLine is what a window runs to start agent: launch's own line, or,
// when the agent is not on this host, one that says how to install it and
// starts it once it is there (domain.MissingAgentCommandLine). missing says
// which: the caller marks the window as waiting and opens the terminal the
// notice points at.
func (s *Service) commandLine(launch domain.Launch, agent domain.Agent, session string, window int) (line string, missing bool) {
	line = launch.CommandLine(agent)
	if line == "" || s.agentOnHost == nil {
		return line, false
	}
	installed, install := s.agentOnHost(agent.Command())
	if installed {
		return line, false
	}
	var ready []string
	if s.agentReady != nil {
		ready = s.agentReady(agent.Command())
	}
	var started string
	if s.agentStarted != nil {
		started = s.agentStarted.Marker(session, window)
	}
	return domain.MissingAgentCommandLine(agent.Command(), install, ready, line, started), true
}

// agentMissing refuses text for a window still waiting for its agent. That
// window drops what is typed (domain.MissingAgentCommandLine), so taking the
// text would report as sent a message nothing reads. Once the agent is
// there the window is marked as no longer waiting, and takes text as any
// agent's window does; a shell, and a window that never waited, always do.
func (s *Service) agentMissing(session domain.Session, window int) error {
	open, ok := session.Window(window)
	if !ok || !open.Waiting {
		return nil
	}
	command, ok := s.agentOf(session, open)
	if !ok {
		return nil
	}
	started, installed, install := s.agentStartedIn(session, open, command)
	switch {
	case started:
		s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
			if !known {
				return cur, false
			}
			for i := range cur.Windows {
				if cur.Windows[i].Index == window {
					cur.Windows[i].Waiting = false
				}
			}
			return cur, true
		})
		return nil
	case installed:
		return domain.ErrNotReady.WithDetail("%s is starting", command)
	case install != "":
		return domain.ErrNotReady.WithDetail("%s is not installed on this host; install it with %s", command, install)
	default:
		return domain.ErrNotReady.WithDetail("%s is not installed on this host", command)
	}
}

// agentStartedIn says whether a waiting window has handed off to its agent;
// while it has not, whether the agent is on the host already (the window is
// about to start it) and, when it is not, the command that installs it. With
// no AgentStarted, the agent on the host counts as started.
func (s *Service) agentStartedIn(session domain.Session, window domain.Window, command string) (started, installed bool, install string) {
	installed, install = s.agentOnHost(command)
	if s.agentStarted == nil {
		return installed, false, install
	}
	if s.agentStarted.Started(session.ID, window.Index) {
		return true, false, ""
	}
	if installed {
		return false, true, ""
	}
	return false, false, install
}

// agentOf is the command of the agent a window runs, for a lookup on the
// host: the session's own in window 0, the one a window is named after in
// any other. ok is false when there is nothing to look up with, or no agent
// to look up.
func (s *Service) agentOf(session domain.Session, window domain.Window) (command string, ok bool) {
	if s.agentOnHost == nil {
		return "", false
	}
	agent := session.Agent
	if window.Index != 0 {
		if agent, ok = domain.AgentFromCatalogID(window.Name); !ok {
			return "", false
		}
	}
	return agent.Command(), agent.Command() != ""
}

// openInstallTab opens the shell tab a missing agent's notice points at, in
// the session's folder, and adds it to session's windows. A tab that cannot
// be opened leaves the notice and the waiting window as they are: the person
// can still open one from the console.
func (s *Service) openInstallTab(ctx context.Context, session *domain.Session) {
	index, err := s.terminals.NewWindow(ctx, session.TmuxName(), session.Cwd(), "")
	if err != nil {
		return
	}
	session.Windows = append(session.Windows, domain.Window{Index: index, Name: "shell"})
}

// holdLaunch waits, through the gate, until nothing is replacing the agent's
// executable. The blank terminal launches nothing and never waits.
func (s *Service) holdLaunch(ctx context.Context, agent domain.Agent) (release func()) {
	command := agent.Command()
	if s.gate == nil || command == "" {
		return func() {}
	}
	return s.gate.Hold(ctx, command)
}

// setModel puts the launch's model in the agent's own settings file, for an
// agent that takes none on its command line (domain.Launch.ModelSetting). A
// failure leaves the agent on the model it had; the adapter logs it.
func (s *Service) setModel(session domain.Session, launch domain.Launch, agent domain.Agent) {
	setting, ok := launch.ModelSetting(agent)
	settings := s.readersOf(session).ModelSettings
	if !ok || settings == nil {
		return
	}
	_ = settings.SetModel(agent, setting)
}

// trustFolder marks the folder a launch starts in as trusted, so the agent
// starts working instead of waiting on a question about a folder the runner
// itself made for it. A failure only leaves the question on the screen; the
// adapter logs it.
func (s *Service) trustFolder(session domain.Session, agent domain.Agent, dir string) {
	trust := s.readersOf(session).Trust
	if trust == nil {
		return
	}
	_ = trust.Trust(agent, dir)
}
