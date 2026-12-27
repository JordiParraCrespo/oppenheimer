// Package sessions wires the sessions: the worktree and tmux terminal each one
// runs in, and what the runner reads of its agent, on this machine or in the
// agent's own cloud.
package sessions

import (
	"context"
	"log/slog"
	"os"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/files"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/slashcommands"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/statuspty"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/terminal"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/tmux"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/workfolder"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Deps are what the module is built from.
type Deps struct {
	// WorkRoot is the work folder: the repositories' stores and the sessions'
	// folders.
	WorkRoot string
	Dirs     Dirs
	// Executable is this runner, which every agent runs under
	// (`runner pty`); "" runs them bare.
	Executable string
	// CredentialHelper is the command git asks for a session's token.
	CredentialHelper string
	// SystemAgents are the agents' files in the person's own homes, and
	// AccountAgents an account's own, false for one on the system homes.
	SystemAgents  AgentFiles
	AccountAgents func(account string) (AgentFiles, bool)
	// BootID names the machine's current boot, "" where it does not say, and
	// BootTime is when it began: a kept session lost to a reboot comes back
	// on its own.
	BootID   string
	BootTime func() (at time.Time, ok bool)
	// Env is each session's environment.
	Env func(session domain.Session) map[string]string
	// Gate keeps a session from starting an agent CLI its updater is
	// replacing.
	Gate app.LaunchGate
	// AgentOnHost, AgentReady and AgentStarted are how a session waits for an
	// agent this host does not have: it opens a shell that says how to
	// install it, asks when to start it, and says when it has.
	AgentOnHost  func(command string) (installed bool, install string)
	AgentReady   func(command string) []string
	AgentStarted app.AgentHandoffs
	// StatusLine and Tools are the runner's own commands an agent is handed:
	// its status line and its MCP server.
	StatusLine func(session string) string
	Tools      func(session string) []string
	// RemoteControl says whether Claude Code sessions here are reachable from
	// the Claude app too.
	RemoteControl func() bool
	// FreePort finds a loopback port, for an agent that serves its
	// conversation on one (OpenCode).
	FreePort func() (int, error)
}

// Dirs are the runner's own folders the sessions use.
type Dirs struct {
	// TmuxConfig is the file the tmux server is configured by.
	TmuxConfig string
	// Manifests holds the person's own screen manifests.
	Manifests string
	// State holds what is recorded of each session.
	State string
	// Files holds what was pasted into a session and what its agent shared.
	Files string
	// Status and ProgramStatus hold what the agents report of themselves:
	// Claude Code's status lines, and OSC 7501.
	Status, ProgramStatus string
}

// Module is the sessions of this machine.
type Module struct {
	Service       *app.Service
	Conversations *app.Conversations
	// Children is how a session's agent starts, tells and waits on others.
	Children *app.Children
	// Worktrees and WorkFolder are what a session is made in.
	Worktrees  *Worktrees
	WorkFolder *WorkFolder
	// Clients counts who is attached to each session's terminal.
	Clients app.TerminalClients

	agents *agentReaders
}

type (
	// Worktrees is the sessions' git.
	Worktrees = git.Client
	// WorkFolder is the work folder's own bookkeeping: its layout file and
	// the markers of the folders the runner makes there.
	WorkFolder = workfolder.Folder
)

// New builds the module, with the sessions this machine had.
func New(d Deps) (Module, error) {
	terminals, err := tmux.New(tmux.Options{ConfigPath: d.Dirs.TmuxConfig})
	if err != nil {
		return Module{}, err
	}
	layout := domain.Layout{Root: d.WorkRoot}
	m := Module{
		// A create takes a worktree checked out ahead of it and leaves the
		// next one behind.
		Worktrees:  git.New(git.Options{Layout: layout, CredentialHelper: d.CredentialHelper, Spares: true}),
		WorkFolder: workfolder.New(workfolder.Options{Layout: layout}),
		Clients:    terminals,
		agents: newAgentReaders(d.Dirs, d.SystemAgents, d.AccountAgents,
			agentmodel.New(agentmodel.Options{ZCodeProviders: d.SystemAgents.ZCodeProviders})),
	}
	store := state.New(state.Options{Dir: d.Dirs.State, BootID: d.BootID, BootTime: d.BootTime})
	programs := statuspty.New(statuspty.Options{Executable: d.Executable, Dir: d.Dirs.ProgramStatus})
	system := m.agents.system
	m.Service, err = app.New(app.Options{
		Terminals:    terminals,
		Worktrees:    m.Worktrees,
		Classifier:   manifest.New(manifest.Options{Dir: d.Dirs.Manifests}),
		Store:        store,
		Files:        files.New(d.Dirs.Files),
		Places:       m.WorkFolder,
		Layout:       layout,
		Env:          d.Env,
		Gate:         d.Gate,
		AgentOnHost:  d.AgentOnHost,
		AgentReady:   d.AgentReady,
		AgentStarted: d.AgentStarted,
		// A session nobody is asked to approve starts in a folder already
		// trusted, rather than on a question in an empty terminal.
		Trust: system.Trust,
		// ZCode takes no `--model`: the model a session picked goes in its
		// own settings just before it starts.
		ModelSettings: system.ModelSettings,
		// A session launched with no task is named from the first message
		// typed into its agent, read off the agent's own transcript.
		Transcripts:   system.Transcripts,
		StatusLine:    d.StatusLine,
		RemoteControl: d.RemoteControl,
		Tools:         d.Tools,
		// Codex's developer_instructions, which the briefing sets, keep the
		// person's own first.
		OwnInstructions: system.OwnInstructions,
		FreePort:        d.FreePort,
		// The agent runs under `runner pty`, which answers its OSC 7501
		// probe and keeps what it reports: its own word on what it does,
		// ahead of the screen classifier.
		ProgramStatus: programs,
		// The same wrappers, found in the process table: what makes sure an
		// agent that ignores its hangup does not outlive its session.
		Wrappers: programs,
		// A person attached on the host keeps a session from stopping as
		// idle, as the console's attaches do.
		Clients: terminals,
		Readers: m.agents.of,
	})
	if err != nil {
		return Module{}, err
	}
	m.Conversations = app.NewConversations(app.ConversationsOptions{
		Sessions: m.Service, Transcripts: system.Transcripts, Commands: slashcommands.Reader{},
	})
	m.Children = app.NewChildren(app.ChildrenOptions{
		Sessions: m.Service, Terminals: terminals, ProgramStatus: programs,
	})
	return m, nil
}

// Route takes the link's messages that read a session of view's account, or
// ask its agent once, and answer. drivable is the host's exec policy on a
// bot's drive of a terminal, and claudeEnv the environment a reply to a
// Claude Code cloud session is sent in (ClaudeCloud).
func (m Module) Route(port link.Port, view *app.AccountSessions, drivable func() error, claudeEnv []string) link.Route {
	return linkhandler.New(linkhandler.Options{
		Sessions: view, Conversations: view.Conversations(m.Conversations),
		Replier: newReplier(claudeEnv), Drivable: drivable,
	}, port)
}

// Terminals takes the link's messages about the terminals of view's account:
// the attachments the relay opens, their input and output, and the direct
// path beside the link, which answerer, when not nil, offers. typed is told
// that a person typed into a session's terminal.
func (m Module) Terminals(
	port link.Port, logger *slog.Logger, view *app.AccountSessions, answerer *direct.Answerer, typed func(sessionID string),
) link.Route {
	return terminal.New(terminal.Options{
		Sessions: view, Conversations: view.Conversations(m.Conversations),
		Answerer: answerer, Interacted: typed, Logger: logger,
	}, port)
}

// TerminalBuffer is how much of a terminal's output is read at once.
const TerminalBuffer = terminal.ReadBuffer

// TerminalSize is a terminal of cols by rows, kept to what tmux takes.
func TerminalSize(cols, rows int) app.Size { return terminal.Size(cols, rows) }

// RunUnderPTY runs an agent as `runner pty` does, keeping what it reports of
// itself in the file at report, and returns its exit code.
func RunUnderPTY(ctx context.Context, argv []string, report string, in, out *os.File) (int, error) {
	return statuspty.Run(ctx, statuspty.RunOptions{Argv: argv, Report: report, In: in, Out: out})
}

// IsTerminal reports whether f is a terminal, which decides whether the
// command line draws colours or asks a question.
func IsTerminal(f *os.File) bool { return statuspty.IsTerminal(int(f.Fd())) }
