// Package cloudsessions is the sessions a host starts in their agent's own
// cloud (`session.create` with `cloud`), with this host's own CLI, keeping
// nothing of them: no terminal, no worktree left on disk, and nothing the
// sessions service tracks, so no poll of tmux ever reports one stopped.
// Claude Code's lives on claude.ai/code from here; Codex's on
// chatgpt.com/codex, and the host reads where it stands (codex.go);
// Antigravity's in Google's Remote Agents (antigravity.go).
package cloudsessions

import (
	"context"
	"encoding/base64"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// The catalog ids a cloud session can name: the agents a host starts in
// their vendor's cloud (`HOST_CLOUD_AGENT_IDS` in @oppenheimer/shared).
const (
	claudeCloudAgent = "claude-code"
	codexCloudAgent  = "codex"
)

// stageFunc runs one step of a start between its stepper events: began, and
// done with how long it took. download says the step fetches a repository
// this host has not had before.
type stageFunc func(stage domain.Stage, download bool, run func() error) error

// Options is what a host starts its account's cloud sessions with.
type Options struct {
	// Account is the link's: each start, and what it leaves, is its own.
	Account string
	// StateDir holds the ledger and the scratch checkouts.
	StateDir string

	// Claude and Codex are asked for at each use: which home, and so which
	// sign-in, the account's agents run on can change while the host runs.
	Claude      func() ClaudeCloud
	Codex       func() CodexCloud
	Antigravity AntigravityCloud

	// Worktrees and WorkFolder are nil on a host with no git, which then
	// starts none in Claude Code's cloud.
	Worktrees  Worktrees
	WorkFolder WorkFolder
	// Unseal opens the repository token a create carries, and Lend has git's
	// credential helper answer with it, for the id it returns, until giveBack.
	Unseal func(sealed []byte) ([]byte, error)
	Lend   func(commandID, token string, expiresAt time.Time) (id string, giveBack func())

	Reporter Reporter
	// Steps begins a start's stepper, and Failed answers its command and ends
	// its session as failed.
	Steps  func(sessionID string) func(domain.StageEvent)
	Failed func(commandID, sessionID string, err error)
	Logger *slog.Logger
}

// ClaudeCloud starts a task in Claude Code's cloud from a checkout.
type ClaudeCloud interface {
	Start(ctx context.Context, dir, prompt string, flags []string) (domain.CloudStarted, error)
}

// CodexCloud starts threads in Codex cloud and reads where they stand.
type CodexCloud interface {
	Start(ctx context.Context, repository, branch, prompt, environment string) (domain.CloudStarted, error)
	Status(ctx context.Context, threadID string) (string, error)
}

// AntigravityCloud opens a Remote Agents conversation with the CLI's own
// arguments.
type AntigravityCloud interface {
	Start(ctx context.Context, args []string) (domain.CloudStarted, error)
}

// Worktrees is the git a Claude Code cloud start checks its repository out with.
type Worktrees interface {
	Has(repo domain.Repository) bool
	Ensure(ctx context.Context, repo domain.Repository, remote, ref string) error
	AddDetached(ctx context.Context, repo domain.Repository, path, base string) error
	Remove(ctx context.Context, repo domain.Repository, path string, force bool) error
	Exists(path string) bool
}

// WorkFolder makes a workspace's folder.
type WorkFolder interface {
	MakeWorkspace(t domain.Tenant, slug string) error
}

// Reporter logs a session's events, resent until the control plane has them.
type Reporter interface {
	Append(sessionID, kind string, payload any)
	AppendSettled(sessionID, kind string, payload any, settled func())
}

// Handler starts one account's cloud sessions and follows those the host can.
type Handler struct {
	opts Options
	// starts holds the sessions whose cloud start is running or done, so a
	// create sent again does not start a second.
	starts sync.Map
	// codexReporting holds, by session, the Codex status whose event waits on
	// the control plane's ack (codex.go), so a poll in between does not send
	// it twice.
	codexReporting sync.Map
}

func New(opts Options) *Handler { return &Handler{opts: opts} }

// startFunc is one agent's own start of a cloud session, given what
// Create shares: the ledger it records in, the stepper and the failure.
type startFunc func(h *Handler, ctx context.Context, m link.SessionCreate, ledger Ledger, stage stageFunc, fail func(error))

// starters is the agents a host starts in their vendor's cloud, each
// with its own start. A new one is a start and its line here.
var starters = map[string]startFunc{
	claudeCloudAgent:      (*Handler).createClaudeCloud,
	codexCloudAgent:       (*Handler).createCodexCloud,
	antigravityCloudAgent: (*Handler).createAntigravityCloud,
}

// Create starts the session in its agent's cloud: what every agent
// shares is here (the create sent again, the ledger, the steps, the failure),
// and what differs is the agent's own start in starters, which reports
// the cloud session's id as `session.started`'s `agentSessionId`.
//
// A create sent again while one runs does nothing; one sent again after it
// made the session — even across a restart that lost the report — reports the
// session it made, from the ledger, and starts nothing. The runner is
// idempotent by session id, as for any create. A failed one may be sent again.
func (h *Handler) Create(ctx context.Context, m link.SessionCreate) {
	if _, running := h.starts.LoadOrStore(m.SessionID, true); running {
		return
	}
	returned := false
	defer func() {
		// A start that panicked is one that failed: it may be sent again.
		if !returned {
			h.starts.Delete(m.SessionID)
		}
	}()
	h.startCloud(ctx, m)
	returned = true
}

// startCloud is Create past the mark that keeps it to one at a time.
func (h *Handler) startCloud(ctx context.Context, m link.SessionCreate) {
	ledger := NewLedger(h.opts.StateDir)
	if started, ok := ledger.find(m.SessionID, h.opts.Account); ok {
		h.reportStarted(m.SessionID, started)
		return
	}
	fail := func(err error) {
		h.starts.Delete(m.SessionID)
		h.opts.Failed(m.CommandID, m.SessionID, err)
	}

	step := h.opts.Steps(m.SessionID)
	stage := stageFunc(func(s domain.Stage, download bool, run func() error) error {
		began := time.Now()
		step(domain.StageEvent{Stage: s, Download: download})
		if err := run(); err != nil {
			return err
		}
		step(domain.StageEvent{Stage: s, Done: true, Took: time.Since(began)})
		return nil
	})
	start, known := starters[m.Agent]
	if len(m.Checkouts) != 1 || m.Prompt == "" || !known {
		fail(domain.ErrInvalidInput.WithDetail(
			"a cloud session is Claude Code, Codex or Antigravity with one checkout and a task"))
		return
	}
	start(h, ctx, m, ledger, stage, fail)
}

// createClaudeCloud fetches the repository with the frame's own token, checks
// its base out in a scratch directory, runs `claude --cloud` there, reports
// the cloud session it made and removes the scratch directory. Its progress
// is the console's usual stepper: clone, worktree (the scratch checkout),
// agent (the CLI).
func (h *Handler) createClaudeCloud(
	ctx context.Context,
	m link.SessionCreate,
	ledger Ledger,
	stage stageFunc,
	fail func(error),
) {
	if h.opts.Worktrees == nil {
		fail(domain.ErrInvalidInput.WithDetail("this host has no git to start a cloud session with"))
		return
	}
	checkout := m.Checkouts[0]
	sealed, err := base64.StdEncoding.DecodeString(m.Cloud.Sealed)
	if err != nil {
		fail(domain.ErrInvalidInput.WithDetail("the cloud session's token is not base64"))
		return
	}
	token, err := h.opts.Unseal(sealed)
	if err != nil {
		fail(err)
		return
	}
	repo := domain.Repository{
		Tenant:   domain.Tenant{Account: h.opts.Account, Workspace: m.WorkspaceID},
		FullName: checkout.RepositoryFullName, GithubID: checkout.GithubRepoID,
	}
	if err := repo.Validate(); err != nil {
		fail(domain.ErrInvalidInput.WithDetail("%v", err).WithCause(err))
		return
	}
	if h.opts.WorkFolder != nil {
		if err := h.opts.WorkFolder.MakeWorkspace(repo.Tenant, m.OrganizationSlug); err != nil {
			fail(err)
			return
		}
	}

	// Git asks the broker for this token by this name: there is no session
	// on the host for a credential ask to name.
	id, giveBack := h.opts.Lend(m.CommandID, string(token), m.Cloud.ExpiresAt)
	defer giveBack()
	gitCtx := domain.WithSession(ctx, id)

	remote := "https://github.com/" + checkout.RepositoryFullName + ".git"
	if err := stage(domain.StageClone, !h.opts.Worktrees.Has(repo), func() error {
		return h.opts.Worktrees.Ensure(gitCtx, repo, remote, checkout.BaseBranch)
	}); err != nil {
		fail(err)
		return
	}

	scratch := filepath.Join(h.scratchRoot(), m.SessionID)
	// Whatever a start a stopped runner left there, this session's own
	// leftover among it, goes before git is asked for a checkout again.
	h.sweepScratch(gitCtx, repo, m.SessionID)
	if err := stage(domain.StageWorktree, false, func() error {
		return h.opts.Worktrees.AddDetached(gitCtx, repo, scratch, checkout.BaseBranch)
	}); err != nil {
		h.clearScratch(context.WithoutCancel(ctx), repo, scratch)
		fail(err)
		return
	}
	// Nothing was made in it: the cloud took the commit, not the directory.
	// Starter.Start has stopped the CLI and all it ran by then, so nothing
	// holds it open.
	defer h.clearScratch(context.WithoutCancel(ctx), repo, scratch)

	var started domain.CloudStarted
	if err := stage(domain.StageAgent, false, func() error {
		started, err = h.opts.Claude().Start(ctx, scratch, m.Prompt, cloudFlags(m))
		return err
	}); err != nil {
		fail(err)
		return
	}
	// Remembered before it is reported: a report lost with a restart is
	// recovered from here, never by starting again.
	if err := ledger.Record(m.SessionID, h.opts.Account, m.Agent, started, time.Now()); err != nil {
		h.opts.Logger.Warn("cloud start not remembered", "session", m.SessionID, "error", err)
	}
	h.reportStarted(m.SessionID, started)
}

// scratchRoot holds the scratch checkout of each cloud start while it
// runs, one folder per session, and nothing once it is done. It is this
// account's own: the sweep below knows only its own link's starts, and a
// folder shared by the machine's users is closed to all but the first.
func (h *Handler) scratchRoot() string {
	return filepath.Join(h.opts.StateDir, "cloud", h.opts.Account)
}

// sweepScratch clears the scratch checkouts a start no longer running
// left behind: a runner stopped or restarted mid-start never reached its
// removal, and the folder would stay on the disk for good. A start of this process still
// running keeps its folder; current, the session about to start, has not
// made one yet, so a leftover at its path is cleared too.
func (h *Handler) sweepScratch(ctx context.Context, repo domain.Repository, current string) {
	entries, err := os.ReadDir(h.scratchRoot())
	if err != nil {
		return
	}
	for _, entry := range entries {
		name := entry.Name()
		if _, running := h.starts.Load(name); running && name != current {
			continue
		}
		h.clearScratch(ctx, repo, filepath.Join(h.scratchRoot(), name))
	}
}

// clearScratch is the one way a scratch checkout leaves the disk: git
// removes it and forgets its record (a path it still has registered is one
// it refuses to check out again), and a folder git cannot remove, or has no
// record of in repo's store, is deleted outright.
func (h *Handler) clearScratch(ctx context.Context, repo domain.Repository, path string) {
	err := h.opts.Worktrees.Remove(ctx, repo, path, true)
	if err == nil && !h.opts.Worktrees.Exists(path) {
		return
	}
	if err := os.RemoveAll(path); err != nil {
		h.opts.Logger.Warn("cloud checkout left on disk", "path", path, "error", err)
	}
}

// reportStarted is `session.started` for a cloud session: its id is the
// agent's session, and it has no checkout on this host.
func (h *Handler) reportStarted(sessionID string, started domain.CloudStarted) {
	h.opts.Reporter.Append(sessionID, "session.started", map[string]any{
		"agentSessionId": started.ID,
		"cloudUrl":       started.URL,
		"title":          started.Title,
		"checkouts":      []map[string]any{},
	})
}

// cloudFlags is what the frame's launch asks of a Claude Code cloud session
// (its model, permission mode and effort), spelled as the CLI takes them on
// the host. An effort is sent as a level, as a create on the host reads it.
func cloudFlags(m link.SessionCreate) []string {
	launch := domain.Launch{
		Model: m.Launch.Model, Permission: m.Launch.Permission,
		Effort: m.Launch.Effort, EffortIsLevel: true,
	}
	return launch.CloudArgs(domain.AgentClaude)
}
