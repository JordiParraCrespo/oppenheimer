package app

import (
	"sort"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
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
