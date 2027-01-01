// Package host wires the machine this runner is on: its inventory, the agent
// CLIs installed on it, and what its owner lets the bots do there.
package host

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/chrome"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/execpolicy"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/folders"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/jobproc"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/policyfile"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// Deps are what the module is built from.
type Deps struct {
	// Version is the running runner's, reported with the facts.
	Version string
	// WorkspaceRoot is the folder sessions' worktrees live under.
	WorkspaceRoot string
	// UserHome is the account's own folder; ClaudeConfig is the file in it
	// that says which claude.ai account `claude` is signed in as.
	UserHome, ClaudeConfig string
	Policies               PolicyFiles
	// BotState is the runner's side of the bots' homes, and Browsers where
	// their browser profiles live.
	BotState, Browsers string
	Screen             Screen
	// RunnerPath is this binary, which a bot's turn or job calls as `opp`, and
	// Socket the local socket it answers on.
	RunnerPath, Socket string
	// Vault keeps the bots' homes off the host too.
	Vault app.BotHomeVault
	// AgentPath finds an agent CLI's executable, "" when it is not installed.
	AgentPath func(ctx context.Context, command string) string
	// Exclusive runs change, which replaces tool's files, while nothing else
	// changes or starts that tool.
	Exclusive func(ctx context.Context, tool string, change func() error) error
}

// PolicyFiles are where the owner's choices about this host are kept.
type PolicyFiles struct {
	Exec, Computer, Browser, RemoteControl string
}

// Screen is the desktop session the runner was started in, as its environment
// names it: DISPLAY, WAYLAND_DISPLAY, XDG_SESSION_TYPE and XDG_RUNTIME_DIR.
type Screen struct {
	Display, WaylandDisplay, SessionType, RuntimeDir string
}

// Module is this machine.
type Module struct {
	Service *app.Service
	// Tools carries a bot turn's calls to Oppenheimer's tools, from `runner
	// mcp` on the local socket to the control plane on the link.
	Tools *ToolBridge
}

type (
	// ToolBridge is what carries the bots' tool calls.
	ToolBridge = linkhandler.ToolBridge
	// Preferences is where the host's preferences are kept and applied, which
	// belongs to pairing and the service unit.
	Preferences = linkhandler.Preferences
)

// New builds the module. Nothing on the machine is read until it is asked for.
func New(d Deps) Module {
	return Module{Tools: linkhandler.NewToolBridge(), Service: app.New(app.Options{
		Prober:                system.New(),
		Updater:               exclusive{hold: d.Exclusive},
		Installer:             exclusive{hold: d.Exclusive},
		Directories:           folders.Disk{},
		WorkspaceRoot:         d.WorkspaceRoot,
		Version:               d.Version,
		ClaudeAccount:         func() string { return system.ClaudeAccount(d.ClaudeConfig) },
		ExecPolicies:          execpolicy.File{Path: d.Policies.Exec},
		Executor:              system.Executor{},
		ComputerPolicies:      policyfile.Computer{Path: d.Policies.Computer},
		BrowserPolicies:       policyfile.Browser{Path: d.Policies.Browser},
		RemoteControlPolicies: policyfile.RemoteControl{Path: d.Policies.RemoteControl},
		ClaudeHelp:            system.ClaudeHelp,
		BotTurns:              system.BotTurns{},
		BotHomes:              system.BotHomeGit{},
		BotHomeVault:          d.Vault,
		BotState:              d.BotState,
		BotJobs:               jobproc.Processes{},
		RunnerPath:            d.RunnerPath,
		Socket:                d.Socket,
		AgentPath: func(ctx context.Context, command string) (string, error) {
			return d.AgentPath(ctx, command), nil
		},
		Browsers: chrome.New(chrome.Options{
			Dir: d.Browsers, Display: d.Screen.Display, Wayland: d.Screen.WaylandDisplay,
		}),
		Desktop: desktop.New(desktop.Options{
			Display: d.Screen.Display, Home: d.UserHome,
			Wayland: desktop.WaylandSession(d.Screen.SessionType, d.Screen.WaylandDisplay, d.Screen.RuntimeDir),
		}),
	})}
}

// Route takes the host's messages off account's link.
func (m Module) Route(port link.Port, account string, prefs Preferences) link.Route {
	return linkhandler.New(m.Service, port, account, prefs).WithTools(m.Tools)
}

// exclusive updates and installs an agent CLI while nothing else changes or
// starts it.
type exclusive struct {
	hold func(ctx context.Context, tool string, change func() error) error
}

var (
	_ app.Updater   = exclusive{}
	_ app.Installer = exclusive{}
)

func (e exclusive) Update(ctx context.Context, tool, path string, args, env []string) error {
	return e.hold(ctx, tool, func() error { return system.Updater{}.Update(ctx, tool, path, args, env) })
}

func (e exclusive) Install(ctx context.Context, tool, script string) error {
	return e.hold(ctx, tool, func() error { return system.Installer{}.Install(ctx, tool, script) })
}
