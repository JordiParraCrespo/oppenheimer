package cli

// An Antigravity cloud session: a conversation in Google's Remote Agents,
// opened with the host's own `agy --remote-agent`, signed in with the
// person's Google account. Remote Agents run against the Remote Agents
// project's own repositories, so the host fetches nothing: the progress is the
// agent's step alone, and the conversation is followed in the Antigravity app.

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const antigravityCloudAgent = "antigravity"

// AntigravityCloud opens a Remote Agents conversation with the CLI's own
// arguments (cloud.AntigravityStarter).
type AntigravityCloud interface {
	Start(ctx context.Context, args []string) (cloud.Started, error)
}

// createAntigravityCloud opens the conversation in the Remote Agents project
// the create names (`launch.remote.project`, the Oppenheimer project's name),
// with the launch's model and permission, and reports the conversation as the
// session's `agentSessionId`.
func (h *linkHandler) createAntigravityCloud(
	ctx context.Context,
	m link.SessionCreate,
	ledger cloudLedger,
	stage stageFunc,
	fail func(error),
) {
	var project string
	if m.Launch.Remote != nil {
		project = m.Launch.Remote.Project
	}
	launch := sessionsdomain.Launch{
		Model: m.Launch.Model, Permission: m.Launch.Permission,
		Effort: m.Launch.Effort, EffortIsLevel: true, Prompt: m.Prompt,
	}
	args := launch.RemoteStartArgs(sessionsdomain.AgentAntigravity, project)
	if args == nil {
		fail(sessionsdomain.ErrInvalidInput.WithDetail("an Antigravity cloud session names its Remote Agents project"))
		return
	}
	starter := h.app.AntigravityCloud
	if starter == nil {
		starter = cloud.AntigravityStarter{}
	}
	var started cloud.Started
	if err := stage(sessionsdomain.StageAgent, false, func() error {
		var err error
		started, err = starter.Start(ctx, args)
		return err
	}); err != nil {
		fail(err)
		return
	}
	if err := ledger.record(m.SessionID, h.account(), antigravityCloudAgent, started, time.Now()); err != nil {
		h.logger.Warn("cloud start not remembered", "session", m.SessionID, "error", err)
	}
	h.reportCloudStarted(m.SessionID, started)
}
