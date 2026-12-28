// Package layout is where the runner keeps things on a host, and the settings
// it reads there: the directories under ~/.oppenheimer and the work folder, the
// single-instance lock, and the preferences the environment or the console
// sets. The subcommands (internal/cli) and the daemon (internal/daemon) read
// the same ones.
package layout

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// Directory names under the runner home.
const (
	DirBin   = "bin"
	DirLog   = "log"
	DirRun   = "run"
	DirState = "state"
	// DirManifests holds agent manifests newer than the ones compiled in.
	// Nothing on the link writes here yet; an empty directory is the normal
	// case and means the bundled rules are in force.
	DirManifests = "manifests"
	// DirFiles holds the files pasted into or attached to sessions' prompts
	// (images, PDF, text), one directory per session, dropped when the
	// session stops or closes. It keeps its first name on disk, so a runner
	// updated mid-session still finds, and drops, what it saved before.
	DirFiles = "images"
	// DirWhatsApp, under DirState, holds the WhatsApp linked device.
	DirWhatsApp = "whatsapp"
	// DirTelegram, under DirState, holds the Telegram bot's token and outbox.
	DirTelegram = "telegram"
)

// Paths resolves every location the runner uses on a host.
type Paths struct {
	// Home is ~/.oppenheimer: identity, binaries, logs, sockets. Never the
	// user's code, which lives under Workspaces and is never touched by an
	// uninstall.
	Home string
	// UserHome is the account's home directory.
	UserHome string
	// Workspaces is the work folder, where stores and sessions' checkouts live:
	// ~/oppenheimer unless the user chose another directory at
	// install (saved in config.json) or RUNNER_WORKSPACES says otherwise.
	Workspaces string
	// WorkspacesSource says which of those three decided Workspaces, for
	// `status` and `workspaces`: "env", "config" or "default".
	WorkspacesSource string
}

// Environment variables the runner reads. The first two move the layout, for
// development and for tests.
const (
	EnvHome       = "RUNNER_HOME"
	EnvWorkspaces = "RUNNER_WORKSPACES"
	// EnvAgentUpdates set to "off" stops `run` keeping the agent CLIs
	// current, for a host whose agents are pinned by other means (a
	// managed image, a package the person holds back). Anything else, or
	// unset, is on.
	EnvAgentUpdates = "RUNNER_AGENT_UPDATES"
	// EnvWhatsApp set to "off" stops the host offering to hold a WhatsApp
	// linked device. Anything else, or unset, is on.
	EnvWhatsApp = "RUNNER_WHATSAPP"
	// EnvTelegram set to "off" stops the host offering to hold a Telegram
	// bot. Anything else, or unset, is on.
	EnvTelegram = "RUNNER_TELEGRAM"
	// EnvIdleStop is how long a session whose agent is done or at its
	// prompt, and that nobody watches or types into, runs before it is
	// stopped (a Go duration: `90m`, `4h`). `off` never stops one; unset,
	// or a value that does not read, is sessionsapp.DefaultIdleStopAfter.
	EnvIdleStop = "RUNNER_IDLE_STOP"
	// EnvDevices is the simulators and emulators this host offers its
	// sessions, comma-separated serials (`emulator-5554`, or
	// `emulator-5554=Pixel 4` to name one). Unset offers the ones running
	// when a session asks (booted simulators, adb's emulators); `off`
	// offers none.
	EnvDevices = "RUNNER_DEVICES"
	// EnvArgentSimulatorServer is Argent's simulator-server binary, which
	// streams a device's screen. Unset, it is found beside the `argent` on
	// PATH.
	EnvArgentSimulatorServer = "RUNNER_ARGENT_SIMULATOR_SERVER"
	// EnvArgentToolsURL and EnvArgentToken reach Argent's tool-server, the
	// one the host's agents use, which applies the reader's input. Unset,
	// the one Argent has running is read from ~/.argent.
	EnvArgentToolsURL = "RUNNER_ARGENT_TOOLS_URL"
	EnvArgentToken    = "RUNNER_ARGENT_TOKEN"
	// EnvDeviceScreenWidth is the widest, in pixels, a device's screen goes
	// to the console. Unset is DefaultDeviceScreenWidth; `full` sends the
	// device's own resolution.
	EnvDeviceScreenWidth = "RUNNER_DEVICE_SCREEN_WIDTH"
)

// DefaultDeviceScreenWidth is the width a device's screen goes to the console
// at: the Simulator pane draws a phone about 420 CSS pixels wide, 840 on a
// Retina display, and a 720-pixel frame is a fifth of a full iPhone frame's
// bytes, so several fit the link's credit window.
const DefaultDeviceScreenWidth = 720

// DeviceScreenWidth reads EnvDeviceScreenWidth: 0 is `full`.
func DeviceScreenWidth(spec string) (int, error) {
	spec = strings.TrimSpace(spec)
	switch {
	case spec == "":
		return DefaultDeviceScreenWidth, nil
	case strings.EqualFold(spec, "full"):
		return 0, nil
	}
	width, err := strconv.Atoi(spec)
	if err != nil || width < minDeviceScreenWidth || width > maxDeviceScreenWidth {
		return 0, fmt.Errorf("%s: %q is not `full` or a width from %d to %d pixels", EnvDeviceScreenWidth, spec, minDeviceScreenWidth, maxDeviceScreenWidth)
	}
	return width, nil
}

// The widths EnvDeviceScreenWidth takes: narrower is unreadable, wider than
// any phone's screen scales nothing.
const (
	minDeviceScreenWidth = 160
	maxDeviceScreenWidth = 4096
)

// AgentUpdatesEnabled reports whether `run` keeps the agent CLIs current,
// from the setting's value (EnvAgentUpdates, or the console's choice).
func AgentUpdatesEnabled(value string) bool {
	return !strings.EqualFold(strings.TrimSpace(value), "off")
}

// IdleStop is how long an idle session runs before `run` stops it
// (EnvIdleStop): zero is never, and anything that does not read as a
// positive duration is the default, with the reason.
func IdleStop(value string) (after time.Duration, problem string) {
	value = strings.TrimSpace(value)
	switch {
	case value == "":
		return sessionsapp.DefaultIdleStopAfter, ""
	case strings.EqualFold(value, "off"):
		return 0, ""
	}
	after, err := time.ParseDuration(value)
	if err != nil || after <= 0 {
		return sessionsapp.DefaultIdleStopAfter, fmt.Sprintf("%s=%q is not a positive duration or off", EnvIdleStop, value)
	}
	return after, ""
}

// WhatsAppEnabled reports whether the host offers a WhatsApp linked device,
// from the setting's value (EnvWhatsApp, or the console's choice).
func WhatsAppEnabled(value string) bool {
	return !strings.EqualFold(strings.TrimSpace(value), "off")
}

// TelegramEnabled reports whether the host offers to hold a Telegram bot,
// from the setting's value (EnvTelegram, or the console's choice).
func TelegramEnabled(value string) bool {
	return !strings.EqualFold(strings.TrimSpace(value), "off")
}

// ResolvePaths builds the layout, honouring RUNNER_HOME so a second runner
// can be developed on a machine that already hosts one.
func ResolvePaths() (Paths, error) {
	userHome, err := os.UserHomeDir()
	if err != nil {
		return Paths{}, err
	}
	home := os.Getenv(EnvHome)
	if home == "" {
		home = filepath.Join(userHome, ".oppenheimer")
	}
	workspaces, source := os.Getenv(EnvWorkspaces), "env"
	if workspaces == "" {
		workspaces, source = DefaultWorkspaces(userHome), "default"
	}
	return Paths{Home: home, UserHome: userHome, Workspaces: workspaces, WorkspacesSource: source}, nil
}

// DefaultWorkspaces is the work folder when nobody chose otherwise.
func DefaultWorkspaces(userHome string) string {
	return filepath.Join(userHome, "oppenheimer")
}

// syncedFolders are directories a desktop sync client owns. A git worktree an
// agent is writing into, synced mid-write to another machine, is how a repo
// ends up with conflicted copies of its own index.
var syncedFolders = []string{
	"Library/Mobile Documents", "Library/CloudStorage", "Dropbox", "Google Drive", "OneDrive",
}

// ChooseWorkspaces turns a directory a person asked for into one sessions can
// live in, or says why it cannot be. It creates the directory (0700) when it
// is missing, and answers the symlink-resolved path, because git writes
// absolute paths into every worktree and a symlink that later moves would
// strand them. Warnings are for things that work but will hurt.
func ChooseWorkspaces(raw string, p Paths) (dir string, warnings []string, err error) {
	dir = strings.TrimSpace(raw)
	switch {
	case dir == "~":
		dir = p.UserHome
	case strings.HasPrefix(dir, "~/"):
		dir = filepath.Join(p.UserHome, dir[2:])
	}
	if !filepath.IsAbs(dir) {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail("%q is not an absolute path", raw)
	}
	dir = filepath.Clean(dir)
	if dir == "/" || dir == filepath.Clean(p.UserHome) {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail(
			"%s would scatter repositories through a directory that holds other things; choose one of its own, such as %s",
			dir, DefaultWorkspaces(p.UserHome))
	}
	// Checked on the path as typed before anything is created, and again on
	// the resolved path below, so a refusal never leaves a directory behind.
	if within(dir, filepath.Clean(p.Home)) {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail(
			"%s is inside %s, which holds the runner's own files; choose a directory outside it", dir, p.Home)
	}
	if _, statErr := os.Stat(dir); os.IsNotExist(statErr) {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return "", nil, hostdomain.ErrWorkspaces.WithDetail("cannot create %s: %v", dir, err)
		}
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail("%s is not a directory", dir)
	}
	probe, err := os.CreateTemp(dir, ".oppenheimer-probe-*")
	if err != nil {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail("%s is not writable by this account: %v", dir, err)
	}
	_ = probe.Close()
	_ = os.Remove(probe.Name())
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		dir = resolved
	}
	home := filepath.Clean(p.Home)
	if resolved, err := filepath.EvalSymlinks(home); err == nil {
		home = resolved
	}
	if within(dir, home) {
		return "", nil, hostdomain.ErrWorkspaces.WithDetail(
			"%s is inside %s, which holds the runner's own files; choose a directory outside it", dir, p.Home)
	}
	for _, synced := range syncedFolders {
		if strings.Contains(dir+string(filepath.Separator), string(filepath.Separator)+synced+string(filepath.Separator)) {
			warnings = append(warnings, dir+" is inside a synced folder ("+synced+"); syncing git worktrees while an agent writes to them causes conflicts")
			break
		}
	}
	// Said once, here, where the directory is settled: everything below it is
	// checkouts and their dependencies, which nobody searches for by name.
	// A failure is not a reason to refuse the directory — see
	// `ExcludeFromIndexing`.
	if err := ExcludeFromIndexing(dir); err != nil {
		warnings = append(warnings, "could not keep "+dir+" out of the desktop search index ("+err.Error()+"); indexing a session's checkouts costs this host CPU it owes the agents")
	}
	return dir, warnings, nil
}

// within reports whether dir is root or somewhere below it.
func within(dir, root string) bool {
	return dir == root || strings.HasPrefix(dir+string(filepath.Separator), root+string(filepath.Separator))
}

// Bin is the versioned binary directory.
func (p Paths) Bin() string { return filepath.Join(p.Home, DirBin) }

// Current is the symlink the service unit executes.
func (p Paths) Current() string { return filepath.Join(p.Bin(), "current") }

// AppBundle is the macOS app bundle's directory name, the same in the release
// archive and in Bin: the live bundle is Bin/AppBundle, and `current` points
// at the executable inside it.
const AppBundle = "OppenheimerRunner.app"

// Commands holds a `runner` link to this binary, on every session's PATH,
// so an agent types `runner` whatever the versioned file is called.
func (p Paths) Commands() string { return filepath.Join(p.Bin(), "path") }

// Log is the log directory.
func (p Paths) Log() string { return filepath.Join(p.Home, DirLog) }

// RunnerLog and RunnerErrLog are the service's two streams, as its unit names
// them.
func (p Paths) RunnerLog() string { return filepath.Join(p.Log(), "runner.log") }

func (p Paths) RunnerErrLog() string { return filepath.Join(p.Log(), "runner.err.log") }

// Run holds the socket, the single-instance lock and the agent locks.
func (p Paths) Run() string { return filepath.Join(p.Home, DirRun) }

// State holds update.json and sessions.json.
func (p Paths) State() string { return filepath.Join(p.Home, DirState) }

// Manifests is where newer agent manifests are dropped.
func (p Paths) Manifests() string { return filepath.Join(p.Home, DirManifests) }

// WhatsApp is the WhatsApp linked device's directory: its keys and the
// messages waiting for the control plane, readable by the runner's user only.
func (p Paths) WhatsApp() string { return filepath.Join(p.State(), DirWhatsApp) }

// Telegram is the Telegram bot's directory: its token, the poll's offset and
// the messages waiting for the control plane, readable by the runner's user only.
func (p Paths) Telegram() string { return filepath.Join(p.State(), DirTelegram) }

// Files is where pasted files are kept.
func (p Paths) Files() string { return filepath.Join(p.Home, DirFiles) }

// ExecPolicy is what this host lets bots run (`runner exec`): a file in the
// runner home, never under the workspaces a bot's own folder sits in.
func (p Paths) ExecPolicy() string { return filepath.Join(p.Home, "exec.json") }

// ComputerPolicy is whether this host lets bots use its screen (`runner
// computer`): a file in the runner home, beside the exec policy.
func (p Paths) ComputerPolicy() string { return filepath.Join(p.Home, "computer.json") }

// BrowserPolicy is whether this host lets bots drive a browser of their own
// (`runner browser`), beside the other settings; Browsers is where each
// bot's browser keeps its profile.
func (p Paths) BrowserPolicy() string { return filepath.Join(p.Home, "browser.json") }

func (p Paths) Browsers() string { return filepath.Join(p.State(), "browsers") }

// RemoteControlPolicy is `runner remote-control`'s file.
func (p Paths) RemoteControlPolicy() string { return filepath.Join(p.Home, "remote-control.json") }

// Desktop is whether and how this host shares its screen (`runner desktop`):
// a file in the runner home, written on the host and never over the link.
func (p Paths) Desktop() string { return filepath.Join(p.Home, "desktop.json") }

// Socket is the local Unix socket: the runner's only listener.
func (p Paths) Socket() string { return filepath.Join(p.Run(), "runner.sock") }

// Lock is the single-instance lock file.
func (p Paths) Lock() string { return filepath.Join(p.Run(), "runner.lock") }

// SessionsLock is held by the one process that changes this host's sessions:
// the daemon for as long as it runs, or, with none running, a command for as
// long as it works. It is not Lock, which a daemon that finds it taken exits
// over: a daemon waits for a command to finish.
func (p Paths) SessionsLock() string { return filepath.Join(p.Run(), "sessions.lock") }

// AgentLock is the lock file of one agent CLI: held exclusively while its
// updater runs, shared while a session starts it. A file lock rather than a
// mutex because the two may be in different processes — the daemon's round
// and a `runner agents update` typed on the host.
func (p Paths) AgentLock(tool string) string {
	return filepath.Join(p.Run(), "agent-"+tool+".lock")
}

// Ensure creates the directories the runner owns, 0700 — everything it holds
// is either a secret or a log of what the user's agent is doing.
func (p Paths) Ensure() error {
	for _, dir := range []string{p.Home, p.Bin(), p.Log(), p.Run(), p.State(), p.Manifests()} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return err
		}
	}
	return nil
}
