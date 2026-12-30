// Package domain is what a session is: a place to run (a git worktree this
// runner made, or a folder already on the host), a tmux session in it, and
// the windows a browser opens onto that tmux session. It holds the state
// machine and the invariants; the tmux server, git and the screen classifier
// are all somewhere else.
package domain

import (
	"crypto/rand"
	"encoding/base32"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Prefix marks the tmux sessions this runner owns. It is how adoption tells
// our sessions from the user's own, and why a stray `kill-session` can never
// reach a tmux session a person created themselves.
const Prefix = "opp-"

// Socket is the dedicated tmux socket (`tmux -L oppenheimer`), so the runner
// never shares a server with the user's own tmux.
const Socket = "oppenheimer"

// State is where a session is. It is derived from events and from the screen
// classifier; the runner never invents one.
type State string

// States. `working`, `blocked`, `idle`, `done` and `unknown` come from the
// screen manifest; `creating`, `starting`, `stopped` and `closed` are
// lifecycle.
const (
	// StateCreating is a session whose create is still running: its store,
	// worktree or tmux session may not exist yet. It is saved with what the
	// create needs to be finished (Session.Unfinished), since the runner may
	// die mid-create, and never listed or reported: nothing claims a session
	// that was never finished.
	StateCreating State = "creating"
	StateStarting State = "starting"
	StateWorking  State = "working"
	StateBlocked  State = "blocked"
	StateIdle     State = "idle"
	StateDone     State = "done"
	StateUnknown  State = "unknown"
	// StateStopped is a session whose tmux session is gone — after a host
	// reboot, say. Its worktree is intact and Restart recreates window 0.
	StateStopped State = "stopped"
	// StateClosed is a session that is over: its worktree removed, or, for a
	// folder session, its terminal ended.
	StateClosed State = "closed"
)

// Live reports a state whose tmux session should exist.
func (s State) Live() bool {
	switch s {
	case StateStarting, StateWorking, StateBlocked, StateIdle, StateDone, StateUnknown:
		return true
	case StateCreating, StateStopped, StateClosed:
		return false
	}
	return false
}

// Agent is the program window 0 runs.
type Agent string

// Agents. Claude Code is the MVP's first entry; Codex, OpenCode, Grok, Pi,
// Oh My Pi, Antigravity, ZCode, fx, Hermes, Muse and Qwen Code are the others,
// and the shell is the blank terminal with no agent in it.
const (
	AgentClaude      Agent = "claude"
	AgentCodex       Agent = "codex"
	AgentOpenCode    Agent = "opencode"
	AgentGrok        Agent = "grok"
	AgentPi          Agent = "pi"
	AgentOmp         Agent = "omp"
	AgentAntigravity Agent = "antigravity"
	AgentZCode       Agent = "zcode"
	AgentFx          Agent = "fx"
	AgentHermes      Agent = "hermes"
	AgentMuse        Agent = "muse"
	AgentQwen        Agent = "qwen"
	AgentShell       Agent = "shell"
)

// agentCatalogIDs is the runner's view of the catalog's `CODING_AGENT_IDS`:
// each agent it can start and the catalog id the control plane names it by.
// It is the one table; Valid, CatalogID, AgentFromCatalogID and Command all
// read it, so a new agent is one row here and one in the catalog, and a
// test fails when the generated launch table has an id this map lacks.
var agentCatalogIDs = map[Agent]string{
	AgentClaude:      "claude-code",
	AgentCodex:       "codex",
	AgentOpenCode:    "opencode",
	AgentGrok:        "grok",
	AgentPi:          "pi",
	AgentOmp:         "omp",
	AgentAntigravity: "antigravity",
	AgentZCode:       "zcode",
	AgentFx:          "fx",
	AgentHermes:      "hermes",
	AgentMuse:        "muse",
	AgentQwen:        "qwen",
	AgentShell:       "shell",
}

// Agents is every agent the runner knows how to start, in no promised order.
func Agents() []Agent {
	agents := make([]Agent, 0, len(agentCatalogIDs))
	for agent := range agentCatalogIDs {
		agents = append(agents, agent)
	}
	return agents
}

// AgentNames is the name `--agent` takes for every agent the runner can
// start, sorted, for a usage line. withTask keeps only those a first task
// reaches, for a command that starts one with a task: an agent that
// DropsTask would be refused there.
func AgentNames(withTask bool) []string {
	names := make([]string, 0, len(agentCatalogIDs))
	for agent := range agentCatalogIDs {
		if withTask && agent.DropsTask() {
			continue
		}
		names = append(names, string(agent))
	}
	slices.Sort(names)
	return names
}

// Valid reports an agent the runner knows how to start.
func (a Agent) Valid() bool {
	_, ok := agentCatalogIDs[a]
	return ok
}

// CatalogID is the catalog's id for this agent, for snapshots the control
// plane reads; "" for anything the runner does not know, never a guess.
func (a Agent) CatalogID() string {
	return agentCatalogIDs[a]
}

// Command is what the agent is launched as: the catalog's `command`, empty
// for the blank terminal and for an agent the catalog has no row for.
func (a Agent) Command() string {
	return launchCatalog[a.CatalogID()].command
}

// ConfigDirEnv is the variable that moves the agent's home, its login
// included (the catalog's `configDirEnv`): what gives each account on a
// machine a login of its own. "" for an agent that has none.
func (a Agent) ConfigDirEnv() string {
	return launchCatalog[a.CatalogID()].configDirEnv
}

// AgentsWithHomes is every agent whose home a variable moves, in a stable
// order.
func AgentsWithHomes() []Agent {
	var out []Agent
	for agent := range agentCatalogIDs {
		if agent.ConfigDirEnv() != "" {
			out = append(out, agent)
		}
	}
	slices.Sort(out)
	return out
}

// AgentFromCatalogID maps a catalog agent id onto this runner's agent.
func AgentFromCatalogID(id string) (Agent, bool) {
	for agent, catalogID := range agentCatalogIDs {
		if catalogID == id {
			return agent, true
		}
	}
	return "", false
}

// Window is one tmux window in the session: window 0 is the agent, 1 and up
// are plain shells in the same worktree — the tabs of the session view.
type Window struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Agent bool   `json:"agent"`
	// Waiting marks a window whose agent was not on the host at launch: it
	// shows how to install it and starts it once it is there
	// (MissingAgentCommandLine), and takes no typed text meanwhile.
	Waiting bool `json:"waiting,omitempty"`
	// Install is how the runner installs a waiting window's agent, "" when
	// it installs none. It is worked out when the windows are listed, for
	// the console to offer, and never recorded.
	Install string `json:"-"`
}

// KeepWaiting is live, the windows tmux holds now, with the Waiting mark
// recorded carries over, since tmux knows nothing of it. Window 0 matches
// by index, since tmux renames it as the program in it changes. Any other
// window matches by index and name, so a shell that takes over a closed
// agent window's index does not take its mark too.
func KeepWaiting(recorded, live []Window) []Window {
	out := slices.Clone(live)
	for i, w := range out {
		for _, r := range recorded {
			if r.Waiting && r.Index == w.Index && (w.Index == 0 || r.Name == w.Name) {
				out[i].Waiting = true
			}
		}
	}
	return out
}

// Session is the aggregate.
type Session struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Place is where the session runs: a worktree this runner made, or a
	// folder that was already on the host.
	Place Place `json:"place"`
	// AccountID and WorkspaceID are the work folder's two levels the
	// session's folder and its stores sit under: the control plane's
	// ids, or `local` for a session the CLI made. Empty for a folder session,
	// which owns nothing in the work folder.
	AccountID   string `json:"accountId,omitempty"`
	WorkspaceID string `json:"workspaceId,omitempty"`
	// Owner is the account whose identity's link the session belongs to,
	// recorded when it is created and never changed: what it reports, and
	// what may drive it, is that account's only (AccountSessions). Empty is
	// a session an older runner made, until the runner claims it.
	Owner string `json:"owner,omitempty"`
	// GitAuthor is who the session's commits are by, as the control plane
	// named its creator; zero leaves the machine's own git configuration.
	GitAuthor GitAuthor `json:"gitAuthor,omitzero"`
	// OwnHomes is whether the session's agents run on its account's own
	// homes rather than the system ones, decided when it is created and
	// never changed: a session made before its account had homes of its own
	// keeps reading and resuming the conversation it left in the system
	// homes.
	OwnHomes bool `json:"ownHomes,omitempty"`
	// Dir is a worktree session's own folder,
	// `<work folder>/<account>/<workspace>/sessions.noindex/<slug>`, which holds its
	// marker and its checkout. Empty for a folder session.
	Dir string `json:"dir,omitempty"`
	// Folder is a folder session's folder: the person's, never written to and
	// never deleted.
	Folder string `json:"folder,omitempty"`
	// Repo is `owner/name`. Empty for a folder session.
	Repo string `json:"repo,omitempty"`
	// BaseBranch is what the session's branch was cut from.
	BaseBranch string `json:"baseBranch,omitempty"`
	Branch     string `json:"branch,omitempty"`
	// Worktree is the absolute path of a worktree session's checkout,
	// `<Dir>/<directory name>`: where its agent runs. Empty for a folder
	// session.
	Worktree string `json:"worktree,omitempty"`
	Agent    Agent  `json:"agent"`
	// Launch is how window 0 was started, kept so Restart reproduces it.
	Launch Launch `json:"launch,omitzero"`
	// CheckoutID and GithubRepoID name the control plane's checkout row for
	// the repository, which is what a credential ask is keyed by. Empty for
	// a session the CLI made.
	CheckoutID   string `json:"checkoutId,omitempty"`
	GithubRepoID int64  `json:"githubRepoId,omitempty"`
	// More are the checkouts past the first, for a session over several
	// repositories: each one a worktree of its own store beside the first, in
	// the session's folder, on the same Branch. The first stays in the fields
	// above, so a state file an older runner wrote, which knew only one,
	// still loads as the session it was.
	More    []Checkout `json:"moreCheckouts,omitempty"`
	State   State      `json:"state"`
	Windows []Window   `json:"windows"`
	Created time.Time  `json:"created"`
	Updated time.Time  `json:"updated"`
	// LoginURL is the vendor login link the classifier saw, if any. The
	// console turns it into a button; nothing else is ever linkified.
	LoginURL string `json:"loginUrl,omitempty"`
	// Program is the agent's own last word on what it is doing (OSC 7501),
	// when it said one: why it is blocked, how far along it is, its message.
	// It is read again on every refresh, so it is never saved.
	Program *ProgramStatus `json:"-"`
	// Dirty records that the worktree had uncommitted changes when it was
	// closed, so the console can say so instead of silently dropping work.
	Dirty bool `json:"dirty,omitempty"`
	// Unpushed records that closing the session could not push its branch.
	Unpushed bool `json:"unpushed,omitempty"`
	// PromptReported records that the first message was read off the
	// agent's transcript and handed to the link as `prompt.first`, so a
	// runner that restarts never reports it a second time.
	PromptReported bool `json:"promptReported,omitempty"`
	// Parent is the session whose agent started this one, and empty for a
	// session a person or the control plane started. A child tells its
	// parent when it needs attention or ends, unless Quiet, and ends with
	// its parent unless OutliveParent.
	Parent        string `json:"parent,omitempty"`
	OutliveParent bool   `json:"outliveParent,omitempty"`
	Quiet         bool   `json:"quiet,omitempty"`
	// Keep brings the session back on its own after a reboot (app/keep.go).
	Keep bool `json:"keep,omitempty"`
	// Unfinished is what finishing the session's create takes beyond the
	// session itself, while it is `creating`; nil once it landed. It is
	// replaced whole, never edited.
	Unfinished *Unfinished `json:"unfinished,omitempty"`
}

// Unfinished is the part of a create that only making the session needs.
type Unfinished struct {
	// Existing checks out Branch as it is instead of creating it.
	Existing bool `json:"existing,omitempty"`
	// WorkspaceSlug is recorded in the workspace folder's marker.
	WorkspaceSlug string `json:"workspaceSlug,omitempty"`
	// Sources is where each checkout comes from, in Session.Checkouts' order.
	Sources []Source `json:"sources,omitempty"`
	// Files are the paths of the first task's files, already on this host:
	// the control plane hands each over once.
	Files []string `json:"files,omitempty"`
	// Stopped is set by a stop: the create sent again, by a control plane that
	// has not heard of it yet, makes nothing. Only a restart does.
	Stopped bool `json:"stopped,omitempty"`
}

// Source is what one checkout is fetched from and cut from.
type Source struct {
	// Remote holds no credential: git's helper answers for it.
	Remote      string `json:"remote,omitempty"`
	StartCommit string `json:"startCommit,omitempty"`
}

var (
	ErrRepoName     = errors.New("repository must be owner/name")
	ErrBranchName   = errors.New("branch name is not usable")
	ErrCommitName   = errors.New("start commit is not a full commit id")
	ErrUnknownAgent = errors.New("unknown agent")
	ErrNotLive      = errors.New("session is not running")
	ErrClosed       = errors.New("session is closed")
	ErrNoSuchWindow = errors.New("no such window")
)

// Checkout is one repository a worktree session checked out: a worktree of
// that repository's store, in the session's folder, on the session's branch.
type Checkout struct {
	// Repo is `owner/name`.
	Repo string `json:"repo"`
	// BaseBranch is what the session's branch was cut from in this
	// repository.
	BaseBranch string `json:"baseBranch,omitempty"`
	// Worktree is the checkout's absolute path, `<Dir>/<directory name>`.
	Worktree string `json:"worktree"`
	// CheckoutID and GithubRepoID name the control plane's checkout row,
	// which a credential ask for this repository is keyed by. Empty for a
	// session the CLI made.
	CheckoutID   string `json:"checkoutId,omitempty"`
	GithubRepoID int64  `json:"githubRepoId,omitempty"`
}

// Checkouts is every checkout of a worktree session, the first one first;
// none for a folder session, or for one this host holds no record of.
func (s Session) Checkouts() []Checkout {
	if s.Place == PlaceFolder || (s.Repo == "" && s.Worktree == "" && s.CheckoutID == "") {
		return nil
	}
	first := Checkout{
		Repo: s.Repo, BaseBranch: s.BaseBranch, Worktree: s.Worktree,
		CheckoutID: s.CheckoutID, GithubRepoID: s.GithubRepoID,
	}
	return append([]Checkout{first}, s.More...)
}

// CheckoutFor is the checkout a git request for path is about. A session of
// one checkout answers it whatever the path, as it did before there could be
// more: a store fetched under a repository's old name still sends that name.
// With several, path picks one: it is what git hands a credential helper
// under `credential.useHttpPath`, `owner/name.git` for a GitHub remote,
// matched as GitHub matches names, without regard to case. No path, or one
// that names none of them, answers none rather than a token for the wrong
// repository.
func (s Session) CheckoutFor(path string) (Checkout, bool) {
	checkouts := s.Checkouts()
	if len(checkouts) == 1 {
		return checkouts[0], true
	}
	path = strings.TrimSuffix(strings.Trim(path, "/"), ".git")
	if path == "" {
		return Checkout{}, false
	}
	for _, checkout := range checkouts {
		if strings.EqualFold(checkout.Repo, path) {
			return checkout, true
		}
	}
	return Checkout{}, false
}

// Cwd is where the session's agent and its tabs run: the folder of a folder
// session; the checkout of a worktree session with one; the session's own
// folder for one with several, which holds each checkout as a subfolder, so
// the agent sees every repository it was given.
func (s Session) Cwd() string {
	if s.Place == PlaceFolder {
		return s.Folder
	}
	if len(s.More) > 0 {
		return s.Dir
	}
	return s.Worktree
}

// Repository names the store a worktree session's first checkout was made
// from.
func (s Session) Repository() Repository {
	return s.RepositoryOf(Checkout{Repo: s.Repo, GithubRepoID: s.GithubRepoID})
}

// RepositoryOf names the store one of the session's checkouts was made from.
func (s Session) RepositoryOf(checkout Checkout) Repository {
	return Repository{
		Tenant:   Tenant{Account: s.AccountID, Workspace: s.WorkspaceID},
		FullName: checkout.Repo, GithubID: checkout.GithubRepoID,
	}
}

// TmuxName is the tmux session name: the id, prefixed.
func (s Session) TmuxName() string { return Prefix + s.ID }

// TakesSecond reports whether agent may run in another window of this
// session without taking over the session's conversation, which is window
// 0's. Any other kind of agent may: each keeps its own store. A second copy
// of the session's own agent may only when the session is found by its
// conversation's id: not when the agent is found by its folder
// (Agent.NamesConversation), and not when the session continues a cloud
// one, whose restart continues the newest conversation in the folder. Nor
// when the session follows its agent to a conversation the agent moved to
// (Agent.MovesConversation): a second one starts under an id of its own
// choosing, which reads as a move.
func (s Session) TakesSecond(agent Agent) bool {
	return agent != s.Agent ||
		(agent.NamesConversation() && !agent.MovesConversation() && s.Launch.Teleport == "")
}

// Target addresses one window for tmux.
func (s Session) Target(window int) string {
	return fmt.Sprintf("%s:%d", s.TmuxName(), window)
}

// Window returns a window by index.
func (s Session) Window(index int) (Window, bool) {
	for _, w := range s.Windows {
		if w.Index == index {
			return w, true
		}
	}
	return Window{}, false
}

// NextWindow is the index a new tab gets: one past the highest, so closing a
// tab never makes a later one reuse its number while a client is attached.
func (s Session) NextWindow() int {
	next := 0
	for _, w := range s.Windows {
		if w.Index >= next {
			next = w.Index + 1
		}
	}
	return next
}

// Clone returns a session that shares nothing with this one. Copying the
// struct alone would hand the caller the same Windows backing array, and a
// caller that appended or edited a window would be editing the service's own
// state from outside it.
func (s Session) Clone() Session {
	s.Windows = append([]Window(nil), s.Windows...)
	if s.More != nil {
		s.More = append([]Checkout(nil), s.More...)
	}
	return s
}

// WithState returns a copy in a new state, stamped.
func (s Session) WithState(state State, now time.Time) Session {
	s.State, s.Updated = state, now
	return s
}

// GitAuthor is who a session's commits are by: a name, and an e-mail when
// the control plane knows a verified one.
type GitAuthor struct {
	Name  string `json:"name"`
	Email string `json:"email,omitempty"`
}

// Env is git's author and committer as the session's environment sets
// them; nil for none. Without a verified e-mail the address is set empty,
// never left to the machine's own configuration: on a machine several
// accounts paired, that address can be another account's.
func (g GitAuthor) Env() map[string]string {
	if g.Name == "" {
		return nil
	}
	return map[string]string{
		"GIT_AUTHOR_NAME": g.Name, "GIT_COMMITTER_NAME": g.Name,
		"GIT_AUTHOR_EMAIL": g.Email, "GIT_COMMITTER_EMAIL": g.Email,
	}
}

// ID generation: 12 random characters, lowercase base32 without padding, so a
// session id is unguessable and still fits a tmux session name, a
// branch name and a directory name without quoting.
var idEncoding = base32.NewEncoding("abcdefghijklmnopqrstuvwxyz234567").WithPadding(base32.NoPadding)

// NewID mints a session id.
func NewID() (string, error) {
	raw := make([]byte, 8)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return idEncoding.EncodeToString(raw)[:12], nil
}

// controlPlaneIDPattern is the shape of a session id the control plane mints:
// a UUID, which is what the link protocol's `sessionId` accepts.
var controlPlaneIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// KnownToControlPlane says whether a session id came from the control plane.
// A session the host minted itself with NewID (a child from `runner sessions
// run`, one from `runner sessions create`) is the host's alone: the console
// never sees it, and the link must not carry it, because the control plane
// refuses any frame naming a session id that is not a UUID — a hello holding
// one is refused whole and the host stays offline.
func KnownToControlPlane(id string) bool {
	return controlPlaneIDPattern.MatchString(id)
}

// repoPattern is `owner/name` with the characters GitHub allows.
var repoPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,100}/[A-Za-z0-9._-]{1,100}$`)

// ValidateRepo refuses anything that would not be a safe directory name, and
// in particular anything that could walk out of the workspaces root.
func ValidateRepo(repo string) error {
	if !repoPattern.MatchString(repo) || strings.Contains(repo, "..") {
		return fmt.Errorf("%w: %q", ErrRepoName, repo)
	}
	return nil
}

// branchPattern keeps a branch to what git accepts and a shell needs no
// quoting for. It is deliberately narrower than git's own rules.
var branchPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$`)

// ValidateBranch refuses names git or the filesystem would fight over.
func ValidateBranch(branch string) error {
	switch {
	case !branchPattern.MatchString(branch),
		strings.Contains(branch, ".."),
		strings.HasSuffix(branch, "/"),
		strings.HasSuffix(branch, ".lock"):
		return fmt.Errorf("%w: %q", ErrBranchName, branch)
	}
	return nil
}

// commitPattern is a full object name, SHA-1 or SHA-256: what `git rev-parse
// HEAD` prints. Nothing shorter is taken, so it can never be read as a branch,
// and it starts with no `-`, so it can never be read as an option.
var commitPattern = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)

// ValidateCommit refuses what is not a full commit id.
func ValidateCommit(commit string) error {
	if !commitPattern.MatchString(commit) {
		return fmt.Errorf("%w: %q", ErrCommitName, commit)
	}
	return nil
}

// Slug is the worktree directory's name for a session: the branch, flattened,
// with the id appended so two sessions on one branch never collide.
func Slug(branch, id string) string {
	flat := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
			return r
		default:
			return '-'
		}
	}, branch)
	flat = strings.Trim(flat, "-")
	if len(flat) > 40 {
		flat = flat[:40]
	}
	switch {
	case flat == "":
		return id
	case strings.HasSuffix(flat, id):
		// The default branch is already named after the session; repeating
		// the id would make the directory say it twice.
		return flat
	default:
		return flat + "-" + id
	}
}

// DefaultBranchName is what a session's own branch is called when the user
// did not name one: readable in a PR list, unique by construction.
func DefaultBranchName(id string) string { return "oppenheimer/" + id }

// NoteFile is the session note's name in a worktree session's own folder:
// how the session is set up, for its agent. Claude Code reads CLAUDE.md from
// every folder above the one it runs in, and the session's folder holds the
// checkout without being part of it, so the note reaches that agent and can
// never be committed. Other agents are handed its path at launch
// (Launch.Note).
const NoteFile = "CLAUDE.md"

// Note is the session note's absolute path, or "" for a folder session,
// whose folder is the person's own and gets none.
func (s Session) Note() string {
	if s.Place == PlaceFolder || s.Dir == "" {
		return ""
	}
	return filepath.Join(s.Dir, NoteFile)
}
