package app

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// Options configure the inventory service.
type Options struct {
	Prober Prober
	// WorkspaceRoot is the directory sessions' worktrees live under; its
	// filesystem is the one whose free space matters.
	WorkspaceRoot string
	// Version is the running runner's version, reported with the facts.
	Version string
	// Updater runs the agents' own updaters. Nil disables UpdateAgents.
	Updater Updater
	// Installer runs the catalogs' install scripts. Nil disables Install.
	Installer Installer
	// Directories lists the host's folders for the folder picker. Nil
	// refuses ListFolders.
	Directories Directories
	// ClaudeAccount reads the claude.ai account `claude` is signed in as, ""
	// when none. Nil reports none.
	ClaudeAccount func() string
	// ExecPolicies and Executor run bots' commands (`host.exec`). Either nil
	// refuses Exec.
	ExecPolicies ExecPolicies
	Executor     Executor
	// ComputerPolicies and Desktop let bots use this host's screen
	// (`computer.act`). Either nil refuses Computer.
	ComputerPolicies ComputerPolicies
	Desktop          Desktop
	// BrowserPolicies and Browsers let bots drive a browser of their own on
	// this host (`browser.act`). Either nil refuses Browser.
	BrowserPolicies BrowserPolicies
	// RemoteControlPolicies keeps whether Claude Code sessions here are
	// reachable from the Claude app too.
	RemoteControlPolicies RemoteControlPolicies
	// ClaudeHelp is what `claude --help` prints: whether the installed
	// version takes `--remote-control` before the switch is turned on.
	ClaudeHelp func(context.Context) (string, error)
	Browsers   Browsers
	// BotTurns runs bots' turns as Claude Code (`bot.turn`), found by
	// AgentPath. Either nil refuses BotTurn.
	BotTurns  BotTurnRunner
	AgentPath func(ctx context.Context, command string) (string, error)
	// BotHomes keeps bots' homes under git; BotState is the runner's side of
	// each home (`~/.oppenheimer/bots`), where its git directory lives. A nil
	// BotHomes lays homes out without history.
	BotHomes BotHomeRepo
	BotState string
	// BotHomeVault keeps each home's bundle off the host after every
	// commit, and gives one back to a host laying out a home it has not
	// got: a home moves with its history. Nil keeps homes here only.
	BotHomeVault BotHomeVault
	// BotJobs runs bots' jobs; nil refuses them. RunnerPath is this binary,
	// which a turn and a job call as `opp`.
	BotJobs    BotJobProcesses
	RunnerPath string
	// Socket is the runner's local socket, handed to turns and jobs.
	Socket string
	// Now is the clock; nil is time.Now.
	Now func() time.Time
}

// Service collects the host inventory.
type Service struct {
	prober    Prober
	updater   Updater
	installer Installer
	dirs      Directories
	workspace string
	version   string
	account   func() string
	policies  ExecPolicies
	executor  Executor
	// execSlots bounds the bots' commands running at once; one past it is
	// refused, not queued, so the control plane's wait is the run's.
	execSlots chan struct{}
	computers ComputerPolicies
	desktop   Desktop
	// desktopTurn is held for one action and the capture after it: there is
	// one mouse, so two bots' actions never interleave.
	desktopTurn         chan struct{}
	browserPolicy       BrowserPolicies
	remoteControlPolicy RemoteControlPolicies
	claudeHelp          func(context.Context) (string, error)
	browsers            Browsers
	botTurns            BotTurnRunner
	agentPath           func(ctx context.Context, command string) (string, error)
	// turning names the bots with a turn running here: one at a time each.
	turning   map[string]bool
	turningMu sync.Mutex
	homeRepo  BotHomeRepo
	botState  string
	vault     BotHomeVault
	// vaultMu sends one home's bundle at a time, so a later commit's never
	// lands before an earlier one's.
	vaultMu sync.Mutex
	// homeNames are the bots' names by home, for `bots/README.md`.
	homeNames map[string]string
	jobs      BotJobProcesses
	runner    string
	socket    string
	now       func() time.Time
	// jobsMu keeps two starts from both passing the cap, and a watcher's
	// write from crossing a cancel's.
	jobsMu sync.Mutex
}

// New builds the service.
func New(opts Options) *Service {
	return &Service{
		prober: opts.Prober, updater: opts.Updater, installer: opts.Installer, dirs: opts.Directories,
		workspace: opts.WorkspaceRoot, version: opts.Version, account: opts.ClaudeAccount,
		policies: opts.ExecPolicies, executor: opts.Executor,
		execSlots: make(chan struct{}, domain.MaxConcurrentExecs),
		computers: opts.ComputerPolicies, desktop: opts.Desktop,
		desktopTurn:   make(chan struct{}, 1),
		browserPolicy: opts.BrowserPolicies, remoteControlPolicy: opts.RemoteControlPolicies, claudeHelp: opts.ClaudeHelp, browsers: opts.Browsers,
		botTurns: opts.BotTurns, agentPath: opts.AgentPath, turning: map[string]bool{},
		homeRepo: opts.BotHomes, botState: opts.BotState, vault: opts.BotHomeVault,
		jobs: opts.BotJobs, runner: opts.RunnerPath, socket: opts.Socket, now: now(opts.Now),
	}
}

func now(clock func() time.Time) func() time.Time {
	if clock == nil {
		return time.Now
	}
	return clock
}

// Collect inspects the machine. It answers with whatever it could learn even
// when something is missing, because "tmux is not installed" is a fact to
// report, not an error to swallow the rest of the inventory for.
func (s *Service) Collect(ctx context.Context) (domain.Facts, error) {
	return s.CollectFor(ctx, s.workspace)
}

// CollectFor is Collect for a host whose sessions would live under workspace.
func (s *Service) CollectFor(ctx context.Context, workspace string) (domain.Facts, error) {
	platform, osVersion, err := s.prober.Platform(ctx)
	if err != nil {
		return domain.Facts{}, domain.ErrProbe.WithDetail("read the platform: %v", err).WithCause(err)
	}
	user, home, hostname, root := s.prober.Identity()

	facts := domain.Facts{
		Platform:      platform,
		OSVersion:     osVersion,
		Arch:          arch(),
		Hostname:      hostname,
		User:          user,
		Home:          home,
		Root:          root,
		WorkspacePath: workspace,
		CPUs:          cpus(),
		RunnerVersion: s.version,
	}
	facts.Tools = s.probeTools(ctx)
	if workspace != "" {
		if free, err := s.prober.DiskFree(filepath.Clean(workspace)); err == nil {
			facts.DiskFreeBytes = free
		}
		if total, err := s.prober.DiskTotal(filepath.Clean(workspace)); err == nil {
			facts.DiskTotalBytes = total
		}
	}
	facts.Machine = s.prober.Machine(ctx)
	facts.ServiceManager = platform.ServiceKind()
	if s.account != nil {
		facts.ClaudeAccount = s.account()
	}
	return facts, nil
}

// probesAtOnce is how many tools are asked for their version side by side:
// most are Node programs, whose start keeps a core busy.
const probesAtOnce = 4

// probeTools asks for every tool of the inventory, in its order. A tool may
// take a second to answer, and the control plane waits ten for the hello that
// carries them all.
func (s *Service) probeTools(ctx context.Context) []domain.Tool {
	tools := make([]domain.Tool, len(domain.ProbedTools))
	places := make(chan struct{}, probesAtOnce)
	var probes sync.WaitGroup
	for i, name := range domain.ProbedTools {
		places <- struct{}{}
		// What it is if asking for it meets a bug: not found.
		tools[i].Name, tools[i].Required = name, required(name)
		crash.GoIn(&probes, "asking for a tool's version", func() {
			defer func() { <-places }()
			tool := s.prober.Tool(ctx, name)
			tool.Name, tool.Required = name, required(name)
			tools[i] = tool
		})
	}
	probes.Wait()
	return tools
}

// Preflight collects the facts afresh, bypassing anything the prober cached,
// and reports the first blocking condition as a problem, so the CLI, the
// installer and the control plane all describe a broken host the same way.
func (s *Service) Preflight(ctx context.Context) (domain.Facts, error) {
	s.prober.Invalidate()
	facts, err := s.Collect(ctx)
	if err != nil {
		return facts, err
	}
	switch err := facts.Validate(); {
	case err == nil:
		return facts, nil
	case errors.Is(err, domain.ErrRunningAsRoot):
		return facts, domain.ErrRoot.WithDetail(
			"the runner owns your sessions and must run as your own account, not root").WithCause(err)
	case errors.Is(err, domain.ErrUnsupportedPlatform):
		return facts, domain.ErrPlatformUnsupported.WithDetail(
			"this host is %s; the runner supports %s", facts.Platform, domain.SupportedPlatforms()).WithCause(err)
	case errors.Is(err, domain.ErrToolMissing):
		return facts, domain.ErrPreflight.WithDetail("%v; install it with %s", err, installHint(facts)).WithCause(err)
	case errors.Is(err, domain.ErrDiskLow):
		return facts, domain.ErrDiskPressure.WithDetail(
			"%v on %s, the floor is %s", err, facts.WorkspacePath, domain.HumanBytes(domain.DiskFloor)).WithCause(err)
	default:
		return facts, domain.ErrProbe.WithCause(err)
	}
}

// UpdateAgents runs the unattended updater of every agent CLI found on PATH,
// one after another, and reports what each came to. An agent that is not
// installed is skipped: installing one is the person's choice, keeping it
// current is ours.
//
// Sessions already running keep the binary they started with; the next
// session starts the new one. The versions are read afresh once the round is
// over, so the next heartbeat carries them.
func (s *Service) UpdateAgents(ctx context.Context) []domain.AgentUpdate {
	if s.updater == nil {
		return nil
	}
	type ran struct {
		name   string
		before domain.Tool
		err    error
	}
	var round []ran
	for _, name := range domain.ProbedTools {
		if _, ok := domain.AgentUpdateArgs(name); !ok {
			continue
		}
		before := s.prober.Tool(ctx, name)
		if !before.Found() {
			continue
		}
		// An updater that needs the install method runs only when the path
		// names one; otherwise it would stop to ask, so it is skipped.
		args, ok := domain.ResolveUpdateArgs(name, before.Resolved)
		if !ok {
			continue
		}
		err := s.updater.Update(ctx, name, before.Path, args, domain.UpdateEnv(before.Resolved))
		if ctx.Err() != nil {
			// Shutting down: an updater cut short is not a failure to report.
			return nil
		}
		round = append(round, ran{name: name, before: before, err: err})
	}
	if len(round) == 0 {
		return nil
	}
	// The prober keys its cache on the file, which an in-place update
	// rewrites; one drop for the round is the backstop for one that does not.
	s.prober.Invalidate()
	results := make([]domain.AgentUpdate, 0, len(round))
	for _, r := range round {
		after := s.prober.Tool(ctx, r.name)
		result := domain.AgentUpdate{Tool: r.name, From: r.before.Version, To: after.Version}
		switch {
		case r.err != nil:
			result.Outcome = domain.AgentUpdateFailed
			result.Detail = r.err.Error()
		case !domain.SameVersion(r.before.Version, after.Version):
			result.Outcome = domain.AgentUpdated
		default:
			result.Outcome = domain.AgentCurrent
		}
		results = append(results, result)
	}
	return results
}

// Install puts one catalog tool on this host, user-level and unattended: an
// agent CLI (`runner agents install claude`) or a host tool (`runner tools
// install gh`). It is the person's choice, so it runs only when asked, and it
// is idempotent: a tool already on PATH is reported, not reinstalled.
//
// git and tmux are refused with the package manager's exact command, because
// installing them needs root and the runner never takes it.
func (s *Service) Install(ctx context.Context, name string) (domain.InstallResult, error) {
	platform, _, err := s.prober.Platform(ctx)
	if err != nil {
		return domain.InstallResult{}, domain.ErrProbe.WithDetail("read the platform: %v", err).WithCause(err)
	}
	name = domain.InstallName(name)
	kind, _ := domain.InstallKindOf(name)
	script, err := domain.InstallScript(name, platform)
	switch {
	case errors.Is(err, domain.ErrInstallByPackageManager):
		command := domain.PackageInstallCommand(platform, []string{name})
		if command == "" {
			command = "your package manager"
		}
		return domain.InstallResult{}, domain.ErrInstallUnsupported.WithDetail(
			"%s comes from the package manager and needs root; run: %s", name, command).WithCause(err)
	case errors.Is(err, domain.ErrInstallPlatform):
		return domain.InstallResult{}, domain.ErrInstallUnsupported.WithDetail(
			"there is no installer for %s on %s", name, platform).WithCause(err)
	case err != nil:
		return domain.InstallResult{}, domain.ErrInstallUnsupported.WithDetail(
			"%q is not a tool the runner installs; it installs: %s", name, domain.InstallUsage()).WithCause(err)
	}
	result := domain.InstallResult{Tool: name, Kind: kind}

	s.prober.Invalidate()
	if before := s.prober.Tool(ctx, name); before.Found() {
		result.Outcome, result.Path, result.Version = domain.InstallPresent, before.Path, before.Version
		return result, nil
	}
	if s.installer == nil {
		return result, domain.ErrInstallFailed.WithDetail("this runner was built without an installer")
	}
	if err := s.installer.Install(ctx, name, script); err != nil {
		return result, domain.ErrInstallFailed.WithDetail("%s: %v", name, err).WithCause(err)
	}
	s.prober.Invalidate()
	after := s.prober.Tool(ctx, name)
	if !after.Found() {
		// The script succeeded and left nothing the runner can find: the
		// vendor moved its destination, or the PATH lacks the catalog bin.
		return result, domain.ErrInstallFailed.WithDetail(
			"the installer for %s finished, but %s is still not on PATH", name, name)
	}
	result.Outcome, result.Path, result.Version = domain.InstallInstalled, after.Path, after.Version
	return result, nil
}

// ListFolders lists one directory's sub-directories for the folder picker
// (`fs.list`): path, or the runner account's home when it is empty.
// Hidden directories are left out, the rest sorted without regard to case and
// capped at domain.MaxFolderEntries, and each one that is a git checkout
// carries its branch.
func (s *Service) ListFolders(path string) (domain.FolderListing, error) {
	if s.dirs == nil {
		return domain.FolderListing{}, domain.ErrFolderUnreadable.WithDetail("this runner lists no folders")
	}
	_, home, _, _ := s.prober.Identity()
	if path == "" {
		path = home
	}
	if !filepath.IsAbs(path) {
		return domain.FolderListing{}, domain.ErrFolderNotFound.WithDetail("%q is not an absolute path", path)
	}
	path = filepath.Clean(path)
	names, err := s.subdirectories(path)
	if err != nil {
		return domain.FolderListing{}, err
	}
	kept, truncated := domain.Listable(names)
	listing := domain.FolderListing{
		Path: path, Home: home, Branch: s.dirs.Branch(path),
		Entries: make([]domain.FolderEntry, 0, len(kept)), Truncated: truncated,
	}
	if parent := filepath.Dir(path); parent != path {
		listing.Parent = parent
	}
	for _, name := range kept {
		listing.Entries = append(listing.Entries, domain.FolderEntry{Name: name, Branch: s.dirs.Branch(filepath.Join(path, name))})
	}
	return listing, nil
}

// findBudget is how long a search walks before it answers with what it has:
// the picker asks again on the next keystroke, so a quick partial answer is
// worth more than a complete late one.
const findBudget = 400 * time.Millisecond

// FindFolders searches the directories under path, or the runner account's
// home when it is empty, for the ones whose name holds query (`fs.find`).
// The walk is breadth first and bounded: domain.MaxFindDepth levels,
// domain.MaxFindReads directories read, findBudget of time, hidden
// directories and dependency trees skipped, and a git checkout is found but
// never walked into. A directory under path that cannot be read is passed
// over; only path itself answers with an error.
func (s *Service) FindFolders(path, query string) (domain.FolderSearch, error) {
	if s.dirs == nil {
		return domain.FolderSearch{}, domain.ErrFolderUnreadable.WithDetail("this runner searches no folders")
	}
	_, home, _, _ := s.prober.Identity()
	if path == "" {
		path = home
	}
	if !filepath.IsAbs(path) {
		return domain.FolderSearch{}, domain.ErrFolderNotFound.WithDetail("%q is not an absolute path", path)
	}
	path = filepath.Clean(path)
	names, err := s.subdirectories(path)
	if err != nil {
		return domain.FolderSearch{}, err
	}
	query = strings.ToLower(strings.TrimSpace(query))

	type level struct {
		dir   string
		depth int
		names []string
	}
	started := time.Now()
	queue := []level{{dir: path, depth: 1, names: names}}
	var found []domain.FoundFolder
	reads, stopped := 1, false
	for len(queue) > 0 && !stopped {
		next := queue[0]
		queue = queue[1:]
		for _, name := range next.names {
			if !domain.Searchable(name) {
				continue
			}
			// Every name costs a stat for its branch, the deepest level's
			// included, so the clock is read before each one, not only
			// before a directory is read.
			if time.Since(started) > findBudget {
				stopped = true
				break
			}
			dir := filepath.Join(next.dir, name)
			branch := s.dirs.Branch(dir)
			if rank, ok := domain.MatchFolder(name, query); ok {
				found = append(found, domain.Found(dir, branch, next.depth, rank))
			}
			if branch != "" || next.depth >= domain.MaxFindDepth {
				continue
			}
			if reads >= domain.MaxFindReads {
				stopped = true
				break
			}
			reads++
			children, err := s.dirs.Subdirectories(dir)
			if err != nil || len(children) == 0 {
				continue
			}
			queue = append(queue, level{dir: dir, depth: next.depth + 1, names: children})
		}
	}
	kept, cut := domain.BestFound(found)
	return domain.FolderSearch{Path: path, Home: home, Entries: kept, Truncated: stopped || cut}, nil
}

// subdirectories reads dir's sub-directories, refusing with the FS_* problem
// a person can act on.
func (s *Service) subdirectories(dir string) ([]string, error) {
	names, err := s.dirs.Subdirectories(dir)
	switch {
	case err == nil:
		return names, nil
	case errors.Is(err, fs.ErrNotExist):
		return nil, domain.ErrFolderNotFound.WithDetail("%s does not exist", dir).WithCause(err)
	case errors.Is(err, domain.ErrNotADirectory):
		return nil, domain.ErrFolderNotDir.WithDetail("%s is not a directory", dir).WithCause(err)
	default:
		return nil, domain.ErrFolderUnreadable.WithDetail("%s cannot be read: %v", dir, err).WithCause(err)
	}
}

func required(name string) bool {
	for _, r := range domain.RequiredTools {
		if r == name {
			return true
		}
	}
	return false
}

// installHint names the command that fixes a missing tool on this platform.
func installHint(facts domain.Facts) string {
	if command := domain.PackageInstallCommand(facts.Platform, facts.MissingRequired()); command != "" {
		return command
	}
	return "your package manager"
}
