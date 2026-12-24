package cli

// A cloud session (`session.create` with `cloud`): the task starts in its
// agent's cloud with this host's own CLI, and the host keeps nothing of it.
// No terminal, no worktree left on
// disk, and nothing the sessions service tracks, so no poll of tmux ever
// reports it stopped. Claude Code's lives on claude.ai/code from here;
// Codex's on chatgpt.com/codex, and the host reads where it stands
// (link_cloud_codex.go); Antigravity's in Google's Remote Agents
// (link_cloud_antigravity.go).

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// The catalog ids a cloud session can name: the agents a host starts in
// their vendor's cloud (`HOST_CLOUD_AGENT_IDS` in @oppenheimer/shared).
const (
	claudeCloudAgent = "claude-code"
	codexCloudAgent  = "codex"
)

// CloudStarter starts a task in Claude Code's cloud from a checkout
// (sessions/adapters/cloud).
type CloudStarter interface {
	Start(ctx context.Context, dir, prompt string, flags []string) (cloud.Started, error)
}

// CodexCloud starts threads in Codex cloud and reads where they stand
// (cloud.Codex).
type CodexCloud interface {
	Start(ctx context.Context, repository, branch, prompt, environment string) (cloud.Started, error)
	Status(ctx context.Context, threadID string) (string, error)
}

// stageFunc runs one step of a start between its stepper events: began, and
// done with how long it took. download says the step fetches a repository
// this host has not had before.
type stageFunc func(stage sessionsdomain.Stage, download bool, run func() error) error

// cloudStartFunc is one agent's own start of a cloud session, given what
// createCloud shares: the ledger it records in, the stepper and the failure.
type cloudStartFunc func(h *linkHandler, ctx context.Context, m link.SessionCreate, ledger cloudLedger, stage stageFunc, fail func(error))

// cloudStarters is the agents a host starts in their vendor's cloud, each
// with its own start. A new one is a start and its line here.
var cloudStarters = map[string]cloudStartFunc{
	claudeCloudAgent: (*linkHandler).createClaudeCloud,
	codexCloudAgent:  (*linkHandler).createCodexCloud,
	// link_cloud_antigravity.go
	antigravityCloudAgent: (*linkHandler).createAntigravityCloud,
}

// createCloud starts the session in its agent's cloud: what every agent
// shares is here (the create sent again, the ledger, the steps, the failure),
// and what differs is the agent's own start in cloudStarters, which reports
// the cloud session's id as `session.started`'s `agentSessionId`.
//
// A create sent again while one runs does nothing; one sent again after it
// made the session — even across a restart that lost the report — reports the
// session it made, from the ledger, and starts nothing. The runner is
// idempotent by session id, as for any create. A failed one may be sent again.
func (h *linkHandler) createCloud(ctx context.Context, m link.SessionCreate) {
	if _, running := h.cloudStarts.LoadOrStore(m.SessionID, true); running {
		return
	}
	ledger := newCloudLedger(h.app.Paths.State())
	if started, ok := ledger.find(m.SessionID, h.account()); ok {
		h.reportCloudStarted(m.SessionID, started)
		return
	}
	fail := func(err error) {
		h.cloudStarts.Delete(m.SessionID)
		h.fail(m.CommandID, err)
		h.reporter.Append(m.SessionID, "session.failed", failurePayload(err))
	}

	steps := newStartSteps(
		func(p link.SessionStepPayload) { h.reporter.Append(m.SessionID, link.SessionStepKind, p) },
		nil, time.Now,
	)
	stage := stageFunc(func(s sessionsdomain.Stage, download bool, run func() error) error {
		began := time.Now()
		steps.stage(sessionsdomain.StageEvent{Stage: s, Download: download})
		if err := run(); err != nil {
			return err
		}
		steps.stage(sessionsdomain.StageEvent{Stage: s, Done: true, Took: time.Since(began)})
		return nil
	})
	start, known := cloudStarters[m.Agent]
	if len(m.Checkouts) != 1 || m.Prompt == "" || !known {
		fail(sessionsdomain.ErrInvalidInput.WithDetail(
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
func (h *linkHandler) createClaudeCloud(
	ctx context.Context,
	m link.SessionCreate,
	ledger cloudLedger,
	stage stageFunc,
	fail func(error),
) {
	if h.app.Worktrees == nil {
		fail(sessionsdomain.ErrInvalidInput.WithDetail("this host has no git to start a cloud session with"))
		return
	}
	checkout := m.Checkouts[0]
	sealed, err := base64.StdEncoding.DecodeString(m.Cloud.Sealed)
	if err != nil {
		fail(sessionsdomain.ErrInvalidInput.WithDetail("the cloud session's token is not base64"))
		return
	}
	token, err := h.unseal(sealed)
	if err != nil {
		fail(err)
		return
	}
	repo := sessionsdomain.Repository{
		Tenant:   sessionsdomain.Tenant{Account: h.account(), Workspace: m.WorkspaceID},
		FullName: checkout.RepositoryFullName, GithubID: checkout.GithubRepoID,
	}
	if err := repo.Validate(); err != nil {
		fail(sessionsdomain.ErrInvalidInput.WithDetail("%v", err).WithCause(err))
		return
	}
	if h.app.WorkFolder != nil {
		if err := h.app.WorkFolder.MakeWorkspace(repo.Tenant, m.OrganizationSlug); err != nil {
			fail(err)
			return
		}
	}

	// Git asks the broker for this token by this name: there is no session
	// on the host for a credential ask to name.
	id := preparePrefix + m.CommandID
	h.credentials.Hold(id, string(token), m.Cloud.ExpiresAt)
	defer h.credentials.Forget(id)
	gitCtx := sessionsdomain.WithSession(ctx, id)

	remote := "https://github.com/" + checkout.RepositoryFullName + ".git"
	if err := stage(sessionsdomain.StageClone, !h.app.Worktrees.Has(repo), func() error {
		return h.app.Worktrees.Ensure(gitCtx, repo, remote, checkout.BaseBranch)
	}); err != nil {
		fail(err)
		return
	}

	scratch := filepath.Join(h.cloudScratchRoot(), m.SessionID)
	// Whatever a start a stopped runner left there, this session's own
	// leftover among it, goes before git is asked for a checkout again.
	h.sweepCloudScratch(gitCtx, repo, m.SessionID)
	if err := stage(sessionsdomain.StageWorktree, false, func() error {
		return h.app.Worktrees.AddDetached(gitCtx, repo, scratch, checkout.BaseBranch)
	}); err != nil {
		h.clearCloudScratch(context.WithoutCancel(ctx), repo, scratch)
		fail(err)
		return
	}
	// Nothing was made in it: the cloud took the commit, not the directory.
	// Starter.Start has stopped the CLI and all it ran by then, so nothing
	// holds it open.
	defer h.clearCloudScratch(context.WithoutCancel(ctx), repo, scratch)

	starter := h.cloudStarter()
	var started cloud.Started
	if err := stage(sessionsdomain.StageAgent, false, func() error {
		started, err = starter.Start(ctx, scratch, m.Prompt, cloudFlags(m))
		return err
	}); err != nil {
		fail(err)
		return
	}
	// Remembered before it is reported: a report lost with a restart is
	// recovered from here, never by starting again.
	if err := ledger.record(m.SessionID, h.account(), m.Agent, started, time.Now()); err != nil {
		h.logger.Warn("cloud start not remembered", "session", m.SessionID, "error", err)
	}
	h.reportCloudStarted(m.SessionID, started)
}

// cloudScratchRoot holds the scratch checkout of each cloud start while it
// runs, one folder per session, and nothing once it is done. It is this
// account's own: the sweep below knows only its own link's starts, and a
// folder shared by the machine's users is closed to all but the first.
func (h *linkHandler) cloudScratchRoot() string {
	return filepath.Join(h.app.Paths.State(), "cloud", h.account())
}

// sweepCloudScratch clears the scratch checkouts a start no longer running
// left behind: a runner stopped or restarted mid-start never reached its
// removal, and the folder would stay on the disk for good. A start of this process still
// running keeps its folder; current, the session about to start, has not
// made one yet, so a leftover at its path is cleared too.
func (h *linkHandler) sweepCloudScratch(ctx context.Context, repo sessionsdomain.Repository, current string) {
	entries, err := os.ReadDir(h.cloudScratchRoot())
	if err != nil {
		return
	}
	for _, entry := range entries {
		name := entry.Name()
		if _, running := h.cloudStarts.Load(name); running && name != current {
			continue
		}
		h.clearCloudScratch(ctx, repo, filepath.Join(h.cloudScratchRoot(), name))
	}
}

// clearCloudScratch is the one way a scratch checkout leaves the disk: git
// removes it and forgets its record (a path it still has registered is one
// it refuses to check out again), and a folder git cannot remove, or has no
// record of in repo's store, is deleted outright.
func (h *linkHandler) clearCloudScratch(ctx context.Context, repo sessionsdomain.Repository, path string) {
	err := h.app.Worktrees.Remove(ctx, repo, path, true)
	if err == nil && !h.app.Worktrees.Exists(path) {
		return
	}
	if err := os.RemoveAll(path); err != nil {
		h.logger.Warn("cloud checkout left on disk", "path", path, "error", err)
	}
}

// reportCloudStarted is `session.started` for a cloud session: its id is the
// agent's session, and it has no checkout on this host.
func (h *linkHandler) reportCloudStarted(sessionID string, started cloud.Started) {
	h.reporter.Append(sessionID, "session.started", map[string]any{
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
	launch := sessionsdomain.Launch{
		Model: m.Launch.Model, Permission: m.Launch.Permission,
		Effort: m.Launch.Effort, EffortIsLevel: true,
	}
	return launch.CloudArgs(sessionsdomain.AgentClaude)
}

// cloudStarter is `claude --cloud` as this link's account runs it: on its
// own Claude Code home and sign-in, unless the account keeps the system
// homes.
func (h *linkHandler) cloudStarter() CloudStarter {
	if h.app.Homes != nil && h.app.Homes.Own(h.account()) {
		trust := h.app.Homes.TrustStore(h.account())
		return cloud.Starter{
			Env:     h.app.Homes.EnvList(h.account()),
			Trust:   func(dir string) error { return trust.Trust(sessionsdomain.AgentClaude, dir) },
			Prepare: trust.KeepCloudSettingsLocal,
			Forget:  trust.Forget,
		}
	}
	if h.app.Cloud != nil {
		return h.app.Cloud
	}
	return cloud.Starter{}
}
