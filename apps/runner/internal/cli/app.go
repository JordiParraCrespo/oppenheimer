// Package cli is the runner's composition root: the subcommands a person
// types and the installer runs, and the only place that wires the contexts. What `runner run` keeps going is internal/daemon.
package cli

import (
	"context"
	"net"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"runtime"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service"

	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"

	svcdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates"

	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
)

// App is the assembled host agent: the contexts a subcommand needs, wired to
// real adapters. Nothing below this file knows which adapter it got.
type App struct {
	Paths   layout.Paths
	Version string

	Host *hostapp.Service
	// Identities is every account this machine is paired with, one host
	// each.
	Identities *pairapp.Identities
	// Pairing is the first account's, which keeps the machine's settings
	// (channel, pin, work folder, preferences); it follows the registry when
	// that account is unpaired.
	Pairing *pairapp.Service
	Service *svcapp.Service
	// Preferences are the host's settings chosen from the console, as saved
	// in config.json when New ran (layout/preferences.go); setting reads them.
	Preferences map[string]string
	// Sessions is the worktree-plus-tmux lifecycle.
	Sessions *sessionsapp.Service
	// Conversations reads a session's conversation off its agent's
	// transcript: the chat view and `transcript.read`.
	Conversations *sessionsapp.Conversations
	// Children is how a session's agent starts, tells and waits on others.
	Children *sessionsapp.Children
	// Updates is nil on a host that is not paired: the release URL and the
	// channel come from the identity, so there is nothing to build from.
	Updates *updapp.Service
	// Recovery rolls a failed update back, paired or not
	// (daemon/update_loop.go).
	Recovery *updapp.Service
	// Binaries is the versioned layout, exposed for `status`.
	Binaries *updates.Binaries
	// Clients counts who is attached to the sessions' terminals.
	Clients sessionsapp.TerminalClients
	// Worktrees is the sessions' git, kept for waiting on the spare worktree
	// it makes after a create (CreateSession).
	Worktrees *sessions.Worktrees
	// ClaudeCloud starts a task in Claude Code's cloud with an account's own
	// `claude` (daemon/link_cloud.go).
	ClaudeCloud func(account string, env []string) sessions.ClaudeCloud
	// WorkFolder is the work folder's own bookkeeping: its layout file and
	// the markers of the folders the runner makes there.
	WorkFolder *sessions.WorkFolder
	// Homes is where each account's agents keep their homes and logins.
	Homes *agentHomes
	// Devices is the simulators and emulators this host offers its sessions,
	// one each.
	Devices devices.Module
	// Ports is the TCP ports sessions' processes listen on, for the
	// console's preview.
	Ports ports.Module
	// Desktop is the host's own screen, through the screen-sharing server
	// on its loopback, when its owner shares it (`runner desktop`).
	Desktop desktop.Module
	// BotTools carries a bot turn's calls to Oppenheimer's tools, from
	// `runner mcp` on the socket to the control plane on the link.
	BotTools *host.ToolBridge
}

// newForDoctor is the part of the host agent the doctor looks through. It
// leaves the sessions out and goes on when the runner's own folder cannot be
// written or read: those are what the doctor is there to tell.
func newForDoctor(version string) (*App, error) {
	paths, err := layout.ResolvePaths()
	if err != nil {
		return nil, err
	}
	_ = paths.Ensure()
	app, err := newGround(paths, version)
	if err != nil {
		return nil, err
	}
	_ = app.addUpdates()
	return app, nil
}

// newGround is what the rest of App stands on: who the runner is, the machine,
// and its service. It writes nothing.
func newGround(paths layout.Paths, version string) (*App, error) {
	identities := pairing.New(pairing.Deps{Home: paths.Home, UserAgent: "oppenheimer-runner/" + version}).Identities
	pairingSvc := identities.Primary()
	// The directory the user chose at install lives in the first identity's
	// config.json; the environment still wins, which is how a second runner
	// is developed on a machine that already hosts one. Read before anything
	// that is built on the workspace root, so the daemon, `status` and
	// `sessions` agree on it.
	machine, machineErr := pairingSvc.Identity()
	if paths.WorkspacesSource != "env" && machineErr == nil && machine.WorkspacesPath != "" {
		paths.Workspaces, paths.WorkspacesSource = machine.WorkspacesPath, "config"
	}

	// Before anything probes or starts tmux: the directories the catalog's
	// installers write to, so a CLI the runner installed is on the PATH of
	// the probe, the service and every session; and `runner` itself, for a
	// session's agent to call by name.
	if err := os.Setenv("PATH", runnerPATH(WithInstallBins(os.Getenv("PATH"), paths.UserHome), paths)); err != nil {
		return nil, err
	}
	// The vault reaches the control plane with the primary identity's
	// assertion: a bot's home belongs to the account that paired first.
	vault := homeVault{
		origin: func() (string, error) {
			identity, err := pairingSvc.Identity()
			return identity.ControlPlaneURL, err
		},
		bootToken: func(ctx context.Context) (string, error) { return pairingSvc.BootToken(ctx) },
		version:   version,
		client:    &http.Client{},
	}
	machineHost := host.New(host.Deps{
		Version: version, WorkspaceRoot: paths.Workspaces,
		UserHome: paths.UserHome, ClaudeConfig: claudeConfigPath(paths),
		Policies: host.PolicyFiles{
			Exec: paths.ExecPolicy(), Computer: paths.ComputerPolicy(),
			Browser: paths.BrowserPolicy(), RemoteControl: paths.RemoteControlPolicy(),
		},
		BotState: filepath.Join(paths.Home, "bots"), Browsers: paths.Browsers(),
		Screen: host.Screen{
			Display: os.Getenv("DISPLAY"), WaylandDisplay: os.Getenv("WAYLAND_DISPLAY"),
			SessionType: os.Getenv("XDG_SESSION_TYPE"), RuntimeDir: os.Getenv("XDG_RUNTIME_DIR"),
		},
		RunnerPath: runnerExecutable(), Socket: paths.Socket(),
		Vault: vault, AgentPath: agentPath,
		Exclusive: func(ctx context.Context, tool string, change func() error) error {
			return withAgentLock(ctx, paths, tool, change)
		},
	})
	serviceSvc := service.New(service.Deps{OS: runtime.GOOS, Home: paths.UserHome, UID: os.Getuid(), Unit: unit(paths)}).Service

	app := &App{
		Paths: paths, Version: version,
		Host: machineHost.Service, Identities: identities, Pairing: pairingSvc, Service: serviceSvc,
		BotTools: machineHost.Tools,
	}
	if machineErr == nil {
		app.Preferences = machine.Preferences
	}

	return app, nil
}

// addUpdates wires the update context. It makes the folder of the binaries,
// and reads the identity when there is one, which is what decides whether
// Updates exists at all.
func (a *App) addUpdates() error {
	updateDeps := updates.Deps{BinDir: a.Paths.Bin(), Bundle: "", StateDir: a.Paths.State(), Version: a.Version, Restarter: a.Service, Follows: nil}
	if runtime.GOOS == "darwin" {
		updateDeps.Bundle = layout.AppBundle
	}
	if machine, err := a.Pairing.Identity(); err == nil {
		updateDeps.Follows = &updates.ReleaseLine{
			BaseURL: releaseBaseURL(machine), Channel: string(machine.Channel),
			Pinned: func() string {
				if now, err := a.Pairing.Identity(); err == nil {
					return now.PinnedVersion
				}
				return machine.PinnedVersion
			},
		}
	}
	updating, err := updates.New(updateDeps)
	if err != nil {
		return err
	}
	a.Updates, a.Recovery, a.Binaries = updating.Service, updating.Recovery, updating.Binaries
	return nil
}

// New wires the host agent.
func New(version string) (*App, error) {
	paths, err := layout.ResolvePaths()
	if err != nil {
		return nil, err
	}
	if err := paths.Ensure(); err != nil {
		return nil, err
	}
	linkRunner(paths)
	app, err := newGround(paths, version)
	if err != nil {
		return nil, err
	}
	if err := app.addUpdates(); err != nil {
		return nil, err
	}
	paths = app.Paths

	app.Homes = newAgentHomes(paths, app.Identities)
	if app.Devices, err = hostDevices(false, app.setting(layout.EnvDeviceScreenWidth)); err != nil {
		return nil, err
	}
	app.Ports = ports.New(ports.Deps{OS: runtime.GOOS})
	app.Desktop = desktop.New(desktop.Deps{SettingsPath: paths.Desktop()})
	work, err := sessions.New(sessions.Deps{
		WorkRoot: paths.Workspaces,
		Dirs: sessions.Dirs{
			TmuxConfig: filepath.Join(paths.Home, "tmux.conf"), Manifests: paths.Manifests(),
			State: paths.State(), Files: paths.Files(),
			Status: StatusDir(paths), ProgramStatus: programStatusDir(paths),
		},
		Executable: stableRunner(paths), CredentialHelper: credentialHelper(),
		SystemAgents: systemAgentFiles(paths), AccountAgents: app.Homes.Files,
		BootID:   host.BootID(context.Background()),
		BootTime: func() (time.Time, bool) { return host.BootTime(context.Background()) },
		Env:      app.sessionEnviron,
		Gate:     agentGate{paths: paths},
		AgentOnHost: func(command string) (bool, string) {
			return agentOnHost(context.Background(), host.Platform, command)
		},
		AgentReady: func(command string) []string {
			if executable := stableRunner(paths); executable != "" {
				return []string{executable, "agents", "ready", command}
			}
			return nil
		},
		AgentStarted: agentHandoffs{dir: filepath.Join(paths.Run(), "handoffs")},
		StatusLine:   statusLineCommand,
		// The session and the socket are the MCP server's arguments, not its
		// environment, which Codex does not pass to one.
		Tools: func(session string) []string { return sessionTools(paths, session) },
		// A setting that cannot be read is off, never a failed launch.
		RemoteControl: func() bool {
			policy, err := app.Host.RemoteControlPolicy()
			return err == nil && policy.Enabled
		},
		FreePort: freeLoopbackPort,
	})
	if err != nil {
		return nil, err
	}
	app.Sessions, app.Conversations, app.Children = work.Service, work.Conversations, work.Children
	app.Worktrees, app.WorkFolder, app.Clients = work.Worktrees, work.WorkFolder, work.Clients
	app.ClaudeCloud = work.ClaudeCloud
	return app, nil
}

// DefaultReleaseBaseURL is where signed releases live when a control plane
// did not name one at registration.
const DefaultReleaseBaseURL = "https://get.oppenheimer.dev/releases"

func releaseBaseURL(identity pairdomain.Identity) string {
	if identity.ReleaseBaseURL != "" {
		return identity.ReleaseBaseURL
	}
	return DefaultReleaseBaseURL
}

// unit is the service unit this host would install. It executes the `current`
// symlink, never a versioned path, so an update is a symlink swap plus a
// restart.
func unit(paths layout.Paths) svcdomain.Unit {
	env := map[string]string{}
	if home := os.Getenv(layout.EnvHome); home != "" {
		env[layout.EnvHome] = home
	}
	if workspaces := os.Getenv(layout.EnvWorkspaces); workspaces != "" {
		env[layout.EnvWorkspaces] = workspaces
	}
	// An install that opted out of agent updates stays opted out under the
	// service, which would not otherwise see the installer's environment.
	if updates := os.Getenv(layout.EnvAgentUpdates); updates != "" {
		env[layout.EnvAgentUpdates] = updates
	}
	if whatsApp := os.Getenv(layout.EnvWhatsApp); whatsApp != "" {
		env[layout.EnvWhatsApp] = whatsApp
	}
	if telegram := os.Getenv(layout.EnvTelegram); telegram != "" {
		env[layout.EnvTelegram] = telegram
	}
	if idle := os.Getenv(layout.EnvIdleStop); idle != "" {
		env[layout.EnvIdleStop] = idle
	}
	// The devices and the Argent the installer was told about.
	for _, key := range []string{layout.EnvDevices, layout.EnvArgentSimulatorServer, layout.EnvArgentToolsURL, layout.EnvArgentToken, layout.EnvDeviceScreenWidth, "ANDROID_HOME"} {
		if value := os.Getenv(key); value != "" {
			env[key] = value
		}
	}
	// The installer's PATH, carried onto the service: launchd hands a job
	// `/usr/bin:/bin:/usr/sbin:/sbin` and systemd little more, neither with
	// `/opt/homebrew/bin`, so on a stock Homebrew Mac the service could not
	// see the tmux, git and agent that `runner status`, run from the caller's
	// shell, reports present. The tools the installer verified are then the
	// tools the service can reach.
	if path := ServicePATH(os.Getenv("PATH")); path != "" {
		env["PATH"] = path
	}
	// A UTF-8 locale, for the same reason and from the same gap: launchd and
	// systemd pass none, and a tmux client without one writes `_` in place of
	// every non-ASCII character. `-u` already forces tmux's hand; this is for
	// everything else a session runs, which reads the locale the ordinary way.
	env["LANG"] = utf8Locale(os.Getenv("LANG"))
	env["LC_ALL"] = utf8Locale(os.Getenv("LC_ALL"))
	return svcdomain.Unit{
		ExecPath:   paths.Current(),
		Args:       []string{"run"},
		WorkingDir: paths.UserHome,
		LogDir:     paths.Log(),
		Env:        env,
		User:       accountName(),
	}
}

// accountName is the account the runner runs as. os/user is the source of
// truth: $USER is unset under a service manager and wrong under `sudo -u`,
// and `loginctl enable-linger` needs a real name.
func accountName() string {
	if u, err := user.Current(); err == nil && u.Username != "" {
		return u.Username
	}
	if name := os.Getenv("USER"); name != "" {
		return name
	}
	return os.Getenv("LOGNAME")
}

// RequiredTools re-exports the host context's list, so the CLI does not reach
// into another context's domain for a constant.
var RequiredTools = hostdomain.RequiredTools

// freeLoopbackPort is a port on 127.0.0.1 nothing listens on now, which the
// kernel hands out from its ephemeral range: the agent binds it a moment
// later, and a port given out again inside that moment is unlikely enough to
// leave to a restart.
func freeLoopbackPort() (int, error) {
	var config net.ListenConfig
	listener, err := config.Listen(context.Background(), "tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	return port, listener.Close()
}

// setting is the value a host preference is in effect at: the runner's
// environment, else the host's saved choice, else empty, the default.
func (a *App) setting(env string) string {
	return layout.Setting(env, a.Preferences)
}
