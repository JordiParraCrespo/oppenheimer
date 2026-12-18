package cli

import (
	"context"
	"net"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop"
	desktopapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/app"
	devapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/chrome"
	hostdesktop "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/desktop"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/execpolicy"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/folders"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/jobproc"
	hostlink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/policyfile"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/controlplane"
	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports"
	portsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/adapters/launchd"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/adapters/systemd"
	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"
	svcdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	filestore "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/files"
	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	sessionslink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/slashcommands"
	sessionstate "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/statuspty"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/tmux"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/workfolder"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	tgapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/binaries"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/release"
	updstate "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/state"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	waapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
)

// App is the assembled host agent: the contexts a subcommand needs, wired to
// real adapters. Nothing below this file knows which adapter it got.
type App struct {
	Paths   Paths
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
	// in config.json when New ran (preferences.go); setting reads them.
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
	// Binaries is the versioned layout, exposed for `status`.
	Binaries *binaries.Store
	// StatePath is update.json's location.
	StatePath string
	// UnitPath is the service unit's location.
	UnitPath string
	// Terminals is the runner's tmux server.
	Terminals *tmux.Server
	// Worktrees is the sessions' git, kept for waiting on the spare worktree
	// it makes after a create (CreateSession).
	Worktrees *gitadapter.Client
	// Cloud starts a task in Claude Code's cloud with the host's own
	// `claude` (link_cloud.go); nil is the real CLI.
	Cloud CloudStarter
	// CloudReplies sends a reply to a Claude Code cloud session with the
	// host's own `claude -p … --cloud <id>` (sessions/adapters/linkhandler); nil is the
	// real CLI.
	CloudReplies sessionslink.CloudReplier
	// CodexCloud starts threads in Codex cloud with the host's own ChatGPT
	// sign-in and reads their status (link_cloud_codex.go); nil is Codex
	// cloud itself.
	CodexCloud CodexCloud
	// AntigravityCloud opens conversations in Google's Remote Agents with the
	// host's own `agy --remote-agent` (link_cloud_antigravity.go); nil is the
	// real CLI.
	AntigravityCloud AntigravityCloud
	// WorkFolder is the work folder's own bookkeeping: its layout file and
	// the markers of the folders the runner makes there.
	WorkFolder *workfolder.Folder
	// links are the daemon's control-plane links, one per account, and the
	// sessions' publisher; each answers the credential helper for its own
	// account's sessions.
	links *accountLinks
	// Homes is where each account's agents keep their homes and logins.
	Homes *agentHomes
	// legacyDropped removes an older runner's identity once a link served.
	legacyDropped sync.Once
	// Devices is the simulators and emulators this host offers its sessions,
	// one each; nil is a host that offers none.
	Devices *devapp.Service
	// Ports is the TCP ports sessions' processes listen on, for the
	// console's preview; nil where the runner cannot read them.
	Ports *portsapp.Service
	// Desktop is the host's own screen, through the screen-sharing server
	// on its loopback, when its owner shares it (`runner desktop`).
	Desktop *desktopapp.Service
	// WhatsApp is the host's WhatsApp linked device (whatsapp/adapters/linkhandler),
	// built by the daemon's link; nil is a host that offers none
	// (RUNNER_WHATSAPP=off), or a subcommand that holds no link.
	WhatsApp *waapp.Service
	// Telegram is the host's Telegram bot (telegram/adapters/linkhandler), built by the
	// daemon's link; nil is a host that offers none (RUNNER_TELEGRAM=off), or
	// a subcommand that holds no link.
	Telegram *tgapp.Service
	// BotTools carries a bot turn's calls to Oppenheimer's tools, from
	// `runner mcp` on the socket to the control plane on the link.
	BotTools *hostlink.ToolBridge

	// downloads keeps the runner's own update check and a round of agent
	// updates from running at once: two downloads on one link, and a
	// self-update restart landing in the middle of an agent's install.
	downloads sync.Mutex
}

// New wires the host agent. It reads the identity when there is one, which is
// what decides whether the update context exists at all.
func New(version string) (*App, error) {
	paths, err := ResolvePaths()
	if err != nil {
		return nil, err
	}
	if err := paths.Ensure(); err != nil {
		return nil, err
	}
	linkRunner(paths)

	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry:     pairfile.NewRegistry(paths.Home),
		ControlPlane: controlplane.New(controlplane.Options{UserAgent: "oppenheimer-runner/" + version}),
		Signer:       pairtoken.New(),
		Unsealer:     pairtoken.Unsealer{},
	})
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
	hostSvc := hostapp.New(hostapp.Options{
		Prober:        system.New(),
		Updater:       lockedUpdater{paths: paths, next: system.Updater{}},
		Installer:     lockedInstaller{paths: paths, next: system.Installer{}},
		Directories:   folders.Disk{},
		WorkspaceRoot: paths.Workspaces, Version: version,
		ClaudeAccount:         func() string { return system.ClaudeAccount(claudeConfigPath(paths)) },
		ExecPolicies:          execpolicy.File{Path: paths.ExecPolicy()},
		Executor:              system.Executor{},
		ComputerPolicies:      policyfile.Computer{Path: paths.ComputerPolicy()},
		BrowserPolicies:       policyfile.Browser{Path: paths.BrowserPolicy()},
		RemoteControlPolicies: policyfile.RemoteControl{Path: paths.RemoteControlPolicy()},
		ClaudeHelp:            system.ClaudeHelp,
		BotTurns:              system.BotTurns{},
		BotHomes:              system.BotHomeGit{},
		BotHomeVault:          vault,
		BotState:              filepath.Join(paths.Home, "bots"),
		BotJobs:               jobproc.Processes{},
		RunnerPath:            runnerExecutable(),
		Socket:                paths.Socket(),
		AgentPath: func(ctx context.Context, command string) (string, error) {
			return agentPath(ctx, command), nil
		},
		Browsers: chrome.New(chrome.Options{
			Dir: paths.Browsers(), Display: os.Getenv("DISPLAY"), Wayland: os.Getenv("WAYLAND_DISPLAY"),
		}),
		Desktop: hostdesktop.New(hostdesktop.Options{
			Display: os.Getenv("DISPLAY"), Home: paths.UserHome,
			Wayland: hostdesktop.WaylandSession(os.Getenv("XDG_SESSION_TYPE"), os.Getenv("WAYLAND_DISPLAY"), os.Getenv("XDG_RUNTIME_DIR")),
		}),
	})

	manager := serviceManager(paths)
	serviceSvc := svcapp.New(svcapp.Options{Manager: manager, Unit: unit(paths)})

	app := &App{
		Paths: paths, Version: version,
		Host: hostSvc, Identities: identities, Pairing: pairingSvc, Service: serviceSvc,
		StatePath: filepath.Join(paths.State(), updstate.FileName),
		BotTools:  hostlink.NewToolBridge(),
	}
	if manager != nil {
		app.UnitPath = manager.Path()
	}
	if machineErr == nil {
		app.Preferences = machine.Preferences
	}

	terminals, err := tmux.New(tmux.Options{ConfigPath: filepath.Join(paths.Home, "tmux.conf")})
	if err != nil {
		return nil, err
	}
	layout := sessionsdomain.Layout{Root: paths.Workspaces}
	places := workfolder.New(workfolder.Options{Layout: layout})
	worktrees := gitadapter.New(gitadapter.Options{
		Layout:           layout,
		CredentialHelper: credentialHelper(),
		// A create takes a worktree checked out ahead of it and leaves
		// the next one behind.
		Spares: true,
	})
	devices, err := hostDevices(false, app.setting(EnvDeviceScreenWidth))
	if err != nil {
		return nil, err
	}
	app.Devices = devices
	app.Ports = ports.New()
	app.Desktop = desktop.New(paths.Desktop())
	programStatus := statuspty.New(statuspty.Options{Executable: stableRunner(paths), Dir: programStatusDir(paths)})
	trust := agenttrust.New(agenttrust.Options{
		ClaudeConfig: claudeConfigPath(paths), ClaudeProjects: claudeProjectsPath(paths),
		CodexConfig:         agentHomeFile(paths, "CODEX_HOME", ".codex", "config.toml"),
		AntigravitySettings: antigravitySettings(paths),
	})
	models := agentmodel.New(agentmodel.Options{ZCodeProviders: zcodeProvidersPath(paths)})
	homes := newAgentHomes(paths, identities, sessionsapp.AccountReaders{ModelSettings: models})
	app.Homes = homes
	transcripts := transcript.New(transcript.Options{
		ClaudeProjects:  claudeProjectsPath(paths),
		StatusDir:       StatusDir(paths),
		FilesDir:        paths.Files(),
		CodexSessions:   agentSessionsPath(paths, "CODEX_HOME", ".codex"),
		GrokSessions:    agentSessionsPath(paths, "GROK_HOME", ".grok"),
		QwenProjects:    agentHomeFile(paths, "QWEN_HOME", ".qwen", "projects"),
		ZCodeDatabase:   zcodeDatabase(paths),
		HermesState:     agentHomeFile(paths, "HERMES_HOME", ".hermes", "state.db"),
		AntigravityHome: antigravityHome(paths),
	})
	sessions, err := sessionsapp.New(sessionsapp.Options{
		Terminals:  terminals,
		Worktrees:  worktrees,
		Classifier: manifest.New(manifest.Options{Dir: paths.Manifests()}),
		Store:      sessionstate.New(paths.State()),
		// A kept session lost to a reboot comes back on its own.
		Rebooted: rebootedSinceSaved(sessionstate.New(paths.State()).Path()),
		Files:    filestore.New(paths.Files()),
		Places:   places,
		Layout:   layout,
		Env: func(session sessionsdomain.Session) map[string]string {
			env := sessionEnv(paths, session)
			// Its account's own agent homes, if it was made on them.
			if session.OwnHomes {
				for key, value := range homes.Env(session.Owner) {
					env[key] = value
				}
			}
			// Its commits are signed as its creator, in its account.
			for key, value := range session.GitAuthor.Env() {
				env[key] = value
			}
			pinned, device := pinDevice(app.Devices, session)
			for key, value := range pinned {
				env[key] = value
			}
			writeSessionNote(session, app.Ports != nil, device)
			return env
		},
		// A session never starts an agent CLI its updater is replacing.
		Gate: agentGate{paths: paths},
		// An agent missing from this host opens a shell that says how to
		// install it, rather than a pane that exits and ends the session.
		AgentOnHost: func(command string) (bool, string) {
			return agentOnHost(context.Background(), system.New().Platform, command)
		},
		// The window that waits for it asks this runner when to start it.
		AgentReady: func(command string) []string {
			if executable := stableRunner(paths); executable != "" {
				return []string{executable, "agents", "ready", command}
			}
			return nil
		},
		// It says when it has started the agent, and takes typed text only
		// from then on.
		AgentStarted: agentHandoffs{dir: filepath.Join(paths.Run(), "handoffs")},
		// A session nobody is asked to approve starts in a folder already
		// trusted, rather than on a question in an empty terminal.
		Trust: trust,
		// ZCode takes no `--model`: the model a session picked goes in its
		// own settings just before it starts.
		ModelSettings: models,
		// A session launched with no task is named from the first message
		// typed into its agent, read off the agent's own transcript.
		Transcripts: transcripts,
		// Claude Code hands its status line the context and the plan's usage,
		// which the chat shows; the runner's own takes them on the way.
		StatusLine: statusLineCommand,
		// Claude Code sessions are reachable from the Claude app too when the
		// host says so; a setting that cannot be read is off, never a failed
		// launch.
		RemoteControl: func() bool {
			policy, err := hostSvc.RemoteControlPolicy()
			return err == nil && policy.Enabled
		},
		// Each agent is handed the runner's MCP server (`runner mcp`), the
		// same commands as `runner sessions …` as tools. The session and
		// the socket are its arguments, not its environment, which Codex
		// does not pass to an MCP server.
		Tools: func(session string) []string { return sessionTools(paths, session) },
		// Codex's developer_instructions, which the briefing sets, keep the
		// person's own first.
		OwnInstructions: trust,
		// OpenCode serves its conversation on a loopback port the runner
		// picks, which the chat view reads it through.
		FreePort: freeLoopbackPort,
		// The agent runs under `runner pty`, which answers its OSC 7501
		// probe and keeps what it reports: its own word on what it does,
		// ahead of the screen classifier.
		ProgramStatus: programStatus,
		// The same wrappers, found in the process table: what makes sure an
		// agent that ignores its hangup does not outlive its session.
		Wrappers: programStatus,
		// A person attached on the host keeps a session from stopping as
		// idle, as the console's attaches do.
		Clients: terminals,
		// Each account's transcripts, trusted folders and settings are read
		// in its own agent homes.
		Readers: homes.Readers,
	})
	if err != nil {
		return nil, err
	}
	app.Sessions = sessions
	app.links = newAccountLinks(sessions)
	app.Conversations = sessionsapp.NewConversations(sessionsapp.ConversationsOptions{
		Sessions: sessions, Transcripts: transcripts, Commands: slashcommands.Reader{},
	})
	// Agents run agents: children of a session's agent, on this host.
	app.Children = sessionsapp.NewChildren(sessionsapp.ChildrenOptions{
		Sessions: sessions, Terminals: terminals, ProgramStatus: programStatus,
	})
	app.Worktrees = worktrees
	app.Cloud = cloud.Starter{
		Trust:   func(dir string) error { return trust.Trust(sessionsdomain.AgentClaude, dir) },
		Prepare: trust.KeepCloudSettingsLocal,
		Forget:  trust.Forget,
	}
	app.WorkFolder = places
	app.Terminals = terminals

	binOpts := binaries.Options{
		Dir: paths.Bin(), Name: "runner", HTTP: &http.Client{Timeout: 10 * time.Minute},
	}
	if runtime.GOOS == "darwin" {
		binOpts.Bundle = AppBundle
	}
	binStore, err := binaries.New(binOpts)
	if err != nil {
		return nil, err
	}
	app.Binaries = binStore

	if identity, err := pairingSvc.Identity(); err == nil {
		app.Updates = updapp.New(updapp.Options{
			Releases: release.New(release.Options{BaseURL: releaseBaseURL(identity)}),
			Binaries: binStore,
			// Restarting the service is how a new binary starts running.
			Restarter: serviceSvc,
			State:     updstate.New(paths.State()),
			Version:   version,
			Channel:   string(identity.Channel),
			Pinned:    identity.PinnedVersion,
		})
	}
	return app, nil
}

// sessionEnv is a session's tmux environment. A worktree session's git asks
// the runner's credential helper for the session's own token; a folder
// session's folder is the person's, so its git keeps the person's own
// credentials and is told nothing.
func sessionEnv(paths Paths, session sessionsdomain.Session) map[string]string {
	env := map[string]string{
		"OPPENHEIMER_SESSION": session.ID,
		"OPPENHEIMER_SOCKET":  paths.Socket(),
	}
	// A child's own commands (`runner sessions report`) find its parent.
	if session.Parent != "" {
		env["OPPENHEIMER_PARENT"] = session.Parent
	}
	if session.Place == sessionsdomain.PlaceFolder {
		return env
	}
	// The first checkout's repository, also for a session over several: the
	// one the session is named by and its agent was asked to start in.
	env["OPPENHEIMER_REPO"] = session.Repo
	for key, value := range shellCredentialHelper(paths, len(session.More) > 0) {
		env[key] = value
	}
	return env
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

// serviceManager picks the init system; an unsupported platform gets nil.
func serviceManager(paths Paths) svcapp.Manager {
	switch runtime.GOOS {
	case "darwin":
		return launchd.New(launchd.Options{
			Dir: filepath.Join(paths.UserHome, "Library", "LaunchAgents"),
			UID: os.Getuid(),
		})
	case "linux":
		return systemd.New(systemd.Options{
			Dir:  filepath.Join(paths.UserHome, ".config", "systemd", "user"),
			User: accountName(),
		})
	default:
		return nil
	}
}

// unit is the service unit this host would install. It executes the `current`
// symlink, never a versioned path, so an update is a symlink swap plus a
// restart.
func unit(paths Paths) svcdomain.Unit {
	env := map[string]string{}
	if home := os.Getenv(EnvHome); home != "" {
		env[EnvHome] = home
	}
	if workspaces := os.Getenv(EnvWorkspaces); workspaces != "" {
		env[EnvWorkspaces] = workspaces
	}
	// An install that opted out of agent updates stays opted out under the
	// service, which would not otherwise see the installer's environment.
	if updates := os.Getenv(EnvAgentUpdates); updates != "" {
		env[EnvAgentUpdates] = updates
	}
	if whatsApp := os.Getenv(EnvWhatsApp); whatsApp != "" {
		env[EnvWhatsApp] = whatsApp
	}
	if telegram := os.Getenv(EnvTelegram); telegram != "" {
		env[EnvTelegram] = telegram
	}
	if idle := os.Getenv(EnvIdleStop); idle != "" {
		env[EnvIdleStop] = idle
	}
	// The devices and the Argent the installer was told about.
	for _, key := range []string{EnvDevices, EnvArgentSimulatorServer, EnvArgentToolsURL, EnvArgentToken, EnvDeviceScreenWidth, "ANDROID_HOME"} {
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

// WithInstallBins is path with every catalog installer's directory under
// home appended, each once. Appended, not prepended: a CLI the person
// installed their own way, earlier on PATH, keeps winning over one the runner
// put in `~/.local/bin`.
func WithInstallBins(path, home string) string {
	entries := filepath.SplitList(path)
	for _, bin := range hostdomain.InstallBins() {
		dir := filepath.Join(home, bin)
		if !slices.Contains(entries, dir) {
			entries = append(entries, dir)
		}
	}
	return strings.Join(entries, string(os.PathListSeparator))
}

// rebootedSinceSaved reports whether the host booted after the session map
// at path was last written. The runner writes it whenever a session ends,
// so a map older than the boot holds as live exactly the sessions that were
// running when the host went down.
func rebootedSinceSaved(path string) bool {
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	booted, ok := system.BootTime(context.Background())
	return ok && booted.After(info.ModTime())
}

// WithDir is path with dir appended, once.
func WithDir(path, dir string) string {
	entries := filepath.SplitList(path)
	if slices.Contains(entries, dir) {
		return path
	}
	return strings.Join(append(entries, dir), string(os.PathListSeparator))
}

// ServicePATH is the installer's PATH as the service should carry it: only
// absolute entries, each once. An empty entry or a relative one (`.`, `bin`)
// means "the current directory" to a shell, and the service's current
// directory is the user's home — so a PATH with one would let a file dropped
// there shadow git or tmux for every session. It is dropped rather than
// resolved, because what it meant at install is not what it would mean later.
func ServicePATH(path string) string {
	seen := map[string]bool{}
	var kept []string
	for _, entry := range filepath.SplitList(path) {
		if entry == "" || !filepath.IsAbs(entry) || seen[entry] {
			continue
		}
		seen[entry] = true
		kept = append(kept, entry)
	}
	return strings.Join(kept, string(os.PathListSeparator))
}

// utf8Locale keeps a locale that already names UTF-8 and otherwise answers one
// that does. An installer run from a terminal usually has a good value; a
// package manager's post-install hook often has none, and "no locale" is the
// case that has to come out right.
func utf8Locale(current string) string {
	if strings.Contains(strings.ToUpper(current), "UTF-8") ||
		strings.Contains(strings.ToUpper(current), "UTF8") {
		return current
	}
	return "C.UTF-8"
}

// shellCredentialHelper is git configuration, as environment, that points the
// git in a session's shell at the runner's helper for GitHub. The store is
// blobless, so a `git log -p` or `blame` there fetches contents the checkout
// never needed, and needs the session's token as much as a push does.
// Configuration from the environment is read after every file, so a helper the
// person set up is still asked first.
//
// The helper is the service's `current` link, not this binary: a session
// outlives an update, and the version it was created under may be gone.
//
// A session over several repositories also has git send the repository's
// path (`credential.useHttpPath`), which is how the helper tells whose token
// a fetch wants. A session of one does not: its helper needs no path, and the
// setting would reach the person's own helpers for GitHub too.
func shellCredentialHelper(paths Paths, byPath bool) map[string]string {
	helper := credentialHelper()
	if _, err := os.Stat(paths.Current()); err == nil {
		helper = paths.Current() + " credential-helper"
	}
	if helper == "" {
		return nil
	}
	env := map[string]string{
		"GIT_CONFIG_COUNT":   "1",
		"GIT_CONFIG_KEY_0":   "credential.https://github.com.helper",
		"GIT_CONFIG_VALUE_0": helper,
	}
	if byPath {
		env["GIT_CONFIG_COUNT"] = "2"
		env["GIT_CONFIG_KEY_1"] = "credential.https://github.com.useHttpPath"
		env["GIT_CONFIG_VALUE_1"] = "true"
	}
	return env
}

// credentialHelper is the command git calls for a password: this binary's own
// subcommand, resolved to an absolute path so git finds it whatever PATH a
// session's shell ends up with.
func credentialHelper() string {
	executable, err := os.Executable()
	if err != nil {
		return ""
	}
	return executable + " credential-helper"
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

// claudeConfigPath is where Claude Code keeps its global state: in
// `$CLAUDE_CONFIG_DIR` when that is set, the account's home otherwise. The
// agent runs in a tmux server started by this process, so it sees the same
// variable.
func claudeConfigPath(paths Paths) string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, ".claude.json")
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".claude.json")
}

// claudeProjectsPath is where Claude Code keeps its transcripts, one folder
// per working directory: `projects/` under `$CLAUDE_CONFIG_DIR` when that is
// set, under `~/.claude` otherwise. Unlike its global state, which sits
// beside that folder in the home, the transcripts are inside it.
func claudeProjectsPath(paths Paths) string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, "projects")
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".claude", "projects")
}

// agentSessionsPath is an agent CLI's `sessions/` folder: under the home its
// variable names (`CODEX_HOME`, `GROK_HOME`), else under its folder in the
// user's home. "" when there is no home to look in.
func agentSessionsPath(paths Paths, homeEnv, folder string) string {
	return agentHomeFile(paths, homeEnv, folder, "sessions")
}

// zcodeDatabase is where ZCode keeps its conversations, under the person's
// home; "" when there is no home to look in.
func zcodeDatabase(paths Paths) string {
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".zcode", "cli", "db", "db.sqlite")
}

// antigravityHome is where Antigravity (`agy`) keeps its conversations and
// workspace map, under the person's home; "" when there is no home to look in.
func antigravityHome(paths Paths) string {
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".gemini", "antigravity-cli")
}

// antigravitySettings is agy's settings.json, where it keeps the folders it
// was told to trust; "" when there is no home to find it in.
func antigravitySettings(paths Paths) string {
	if home := antigravityHome(paths); home != "" {
		return filepath.Join(home, "settings.json")
	}
	return ""
}

// agentHomeFile is name inside an agent CLI's home: `$<homeEnv>` when that is
// set, `~/<folder>` otherwise; "" when there is no home to look in.
func agentHomeFile(paths Paths, homeEnv, folder, name string) string {
	if dir := os.Getenv(homeEnv); dir != "" {
		return filepath.Join(dir, name)
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, folder, name)
}

// zcodeProvidersPath is ZCode's personal provider file, whose
// `defaultModelSelection` a new ZCode starts from: under the folder
// `ZCODE_DATA_BASE_DIR` names, else the home (`provider-runtime-env.ts`,
// ZCode 4.0.0). "" when there is no home to find it in.
func zcodeProvidersPath(paths Paths) string {
	base := os.Getenv("ZCODE_DATA_BASE_DIR")
	if base == "" {
		base = paths.UserHome
	}
	if base == "" {
		return ""
	}
	return filepath.Join(base, ".zcode", "v2", "provider_config.json")
}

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
