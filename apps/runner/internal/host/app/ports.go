// Package app holds the host inventory use case and the ports it needs. The
// ports exist so the use case can be tested without a machine: every call
// that touches the operating system goes through Prober.
package app

import (
	"context"
	"image"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// Prober is the operating system, as much of it as this context needs.
type Prober interface {
	// Platform identifies the host family and its version string.
	Platform(ctx context.Context) (domain.Platform, string, error)
	// Tool locates an executable and reads its version. A tool that is not
	// on PATH is returned with an empty Path and no error: absence is an
	// answer, not a failure. The answer may be cached while the executable
	// is unchanged.
	Tool(ctx context.Context, name string) domain.Tool
	// Invalidate drops whatever the prober cached, so the next call asks the
	// machine again: what a preflight means.
	Invalidate()
	// Identity reports who the runner runs as.
	Identity() (user, home, hostname string, root bool)
	// DiskFree reports free bytes on the filesystem holding path. It takes
	// the nearest existing ancestor when the path is not there yet.
	DiskFree(path string) (uint64, error)
	// DiskTotal reports the size of the filesystem holding path, resolved the
	// same way DiskFree resolves it.
	DiskTotal(path string) (uint64, error)
	// Machine reports what the operating system says about the hardware and
	// itself. Fields it cannot read are left empty; it never fails.
	Machine(ctx context.Context) domain.Machine
}

// Updater runs an agent CLI's own updater: the executable at path with args,
// and env on top of the runner's own environment, bounded by
// domain.AgentUpdateTimeout, with no terminal and nothing on stdin. tool is the probed name ("claude"), which is what anything that
// must not start the CLI mid-update waits on. A failure's message is the
// reason, fit to show a person.
type Updater interface {
	Update(ctx context.Context, tool, path string, args, env []string) error
}

// Installer runs a catalog install script for tool: `sh -c script`, as the
// runner's own account, bounded by domain.ToolInstallTimeout, with no
// terminal and nothing on stdin. A failure's message is the reason, fit to
// show a person.
type Installer interface {
	Install(ctx context.Context, tool, script string) error
}

// Directories is the host's file system, as far as the folder picker reads
// it: directory names and the branch a checkout is on, never a file's name
// and never what a file holds.
type Directories interface {
	// Subdirectories names dir's sub-directories, symlinks to directories
	// included, in no order. A dir that is not there answers fs.ErrNotExist,
	// one that cannot be read fs.ErrPermission, and a path that is something
	// else domain.ErrNotADirectory.
	Subdirectories(dir string) ([]string, error)
	// Branch is the branch the git checkout at dir is on, a short commit id
	// when it is detached, or "" when dir is no checkout. It reads what git
	// wrote and never runs git: a listing asks it once per directory shown.
	Branch(dir string) string
}

// ExecPolicies is where the host keeps what it lets bots run: a file only
// the person on the host writes (`runner exec`). Load answers the default,
// off, when nothing was ever saved.
type ExecPolicies interface {
	Load() (domain.ExecPolicy, error)
	Save(domain.ExecPolicy) error
}

// Executor runs one program to completion for a bot: argv directly, no
// shell, stdin empty, its whole process group killed at the timeout, each
// stream cut to its last limit bytes. A program that could not be started
// is an error; one that ran and failed is a result with its exit code.
type Executor interface {
	Run(ctx context.Context, req domain.ExecRequest) (domain.ExecResult, error)
}

// BotTurnRunner runs a bot's turn: proc's program with its args, env and
// stdin, in its folder, each line it prints on stdout handed to line as it
// comes, in order. Its whole process group is killed when ctx ends (a Stop,
// the runner shutting down) or at proc.Timeout. A run that could not be
// started is an error; one that ran, however it ended, is its end.
type BotTurnRunner interface {
	Run(ctx context.Context, proc domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error)
}

// BotHomeRepo keeps a bot's home under git whose directory is the runner's,
// outside the home, so the bot never sees a `.git`.
type BotHomeRepo interface {
	// Init makes the repository when it is missing and writes its exclude
	// file; an existing one keeps its history.
	Init(ctx context.Context, gitDir, workTree, exclude string) error
	// Commit records everything that changed since the last commit, and
	// answers the new commit's hash, or "" when there was nothing to record.
	Commit(ctx context.Context, gitDir, workTree, message string) (string, error)
	// Bundle writes the whole history to path as one file.
	Bundle(ctx context.Context, gitDir, workTree, path string) error
	// Restore makes a missing repository from a bundle and checks its last
	// commit out into the work tree, deleting what previous (the repository
	// the home had here, or "") tracked and the bundle's commit does not.
	Restore(ctx context.Context, gitDir, workTree, bundle, exclude, previous string) error
	// Contains answers whether the bundle's history is all in the home's
	// own: the home is the bundle's, or newer.
	Contains(ctx context.Context, gitDir, workTree, bundle string) (bool, error)
}

// BotHomeVault is where a home's bundle is kept off the host, for moving the
// home: the control plane, which keeps one per bot and hears only the bot's
// home host.
type BotHomeVault interface {
	// Put keeps the bundle at path as the home's latest.
	Put(ctx context.Context, home, path string) error
	// Get writes the home's kept bundle to path, unless what is kept is the
	// bundle whose digest is known (the one this host last sent or
	// restored), or nothing is kept.
	Get(ctx context.Context, home, path, known string) (BotHomeKept, error)
}

// BotHomeKept is what the vault answered for a home.
type BotHomeKept int

const (
	// BotHomeNotKept: nothing is kept for the home.
	BotHomeNotKept BotHomeKept = iota
	// BotHomeKeptUnchanged: what is kept is the bundle this host knows.
	BotHomeKeptUnchanged
	// BotHomeKeptFetched: another bundle is kept, and was written to path.
	BotHomeKeptFetched
)

// BotJobProcesses runs bots' jobs: each detached in a process group of its
// own, so it outlives the runner and is ended whole.
type BotJobProcesses interface {
	// Start runs argv in dir with env, its output appended to logPath, and
	// the exit code written to exitPath when it ends; it answers the group's
	// leader without waiting.
	Start(argv []string, dir string, env []string, logPath, exitPath string) (pid int, err error)
	// Alive says whether any process of the job's group is still there.
	Alive(pid int) bool
	// End signals the whole group: politely, or for good when force is set.
	End(pid int, force bool) error
	// Boot names this boot of the host, "" when it cannot be read.
	Boot() string
}

// ComputerPolicies is where the host keeps whether bots may use its screen:
// a file only the person on the host writes (`runner computer`). Load
// answers the default, off, when nothing was ever saved.
type ComputerPolicies interface {
	Load() (domain.ComputerPolicy, error)
	Save(domain.ComputerPolicy) error
}

// BrowserPolicies is where the host keeps whether bots may drive a browser
// on it: a file only the person on the host writes (`runner browser`). Load
// answers the default, off, when nothing was ever saved.
type BrowserPolicies interface {
	Load() (domain.BrowserPolicy, error)
	Save(domain.BrowserPolicy) error
}

// RemoteControlPolicies is where the host keeps whether its Claude Code
// sessions register with Remote Control (`runner remote-control`). Load
// answers the default, off, when nothing was ever saved.
type RemoteControlPolicies interface {
	Load() (domain.RemoteControlPolicy, error)
	Save(domain.RemoteControlPolicy) error
}

// Browsers is the bots' browsers on this host: one each, started on a bot's
// first open and kept between its actions. A host with no browser to start
// answers an error that wraps domain.ErrNoBrowser; a ref the page no longer
// has, domain.ErrBrowserRef; an action before any page, domain.ErrBrowserNotOpen.
type Browsers interface {
	// Act does one action and answers with the page after it.
	Act(ctx context.Context, req domain.BrowserRequest) (domain.BrowserPage, error)
	// Available says which browser would be started, or why none can be.
	Available() (string, error)
	// CloseAll ends every browser that is open.
	CloseAll()
}

// Desktop is the host's screen, mouse and keyboard. A host with none it can
// reach answers an error that wraps domain.ErrNoScreen, with what is missing;
// any other error is a screen that is there and could not be read or used.
type Desktop interface {
	// Screen is the screen's size in the units Act points in.
	Screen(ctx context.Context) (domain.Screen, error)
	// Capture is what the screen shows now, at whatever size it is drawn.
	Capture(ctx context.Context) (image.Image, error)
	// Act does one action, its coordinates already in Screen's units. It is
	// never asked to take a screenshot or to wait.
	Act(ctx context.Context, req domain.ComputerRequest) error
}
