package sessions

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// CloudStarted is a session an agent's vendor started in its own cloud.
type CloudStarted = cloud.Started

// Where a Codex cloud thread stands.
const (
	CodexPending = cloud.CodexPending
	CodexReady   = cloud.CodexReady
	CodexApplied = cloud.CodexApplied
	CodexError   = cloud.CodexError
)

// CodexSettled reports whether a thread at status is done changing.
func CodexSettled(status string) bool { return cloud.CodexSettled(status) }

// ClaudeCloud starts a task in Claude Code's cloud from a checkout.
type ClaudeCloud interface {
	Start(ctx context.Context, dir, prompt string, flags []string) (CloudStarted, error)
}

// CodexCloud starts threads in Codex cloud and reads where they stand.
type CodexCloud interface {
	Start(ctx context.Context, repository, branch, prompt, environment string) (CloudStarted, error)
	Status(ctx context.Context, threadID string) (string, error)
}

// AntigravityCloud opens a Remote Agents conversation with the CLI's own
// arguments.
type AntigravityCloud interface {
	Start(ctx context.Context, args []string) (CloudStarted, error)
}

// ClaudeCloud is `claude --cloud` as account runs it: in env, which names its
// own home when it has one, with that home's trusted folders.
func (m Module) ClaudeCloud(account string, env []string) ClaudeCloud {
	trust := m.agents.trust(account)
	return cloud.Starter{
		Env:     env,
		Trust:   func(dir string) error { return trust.Trust(domain.AgentClaude, dir) },
		Prepare: trust.KeepCloudSettingsLocal,
		Forget:  trust.Forget,
	}
}

// NewCodexCloud is Codex cloud with the ChatGPT sign-in in home, or where the
// CLI looks for it itself when home is "".
func NewCodexCloud(home string) CodexCloud { return cloud.Codex{Home: home} }

// NewAntigravityCloud is the host's own `agy --remote-agent`.
func NewAntigravityCloud() AntigravityCloud { return cloud.AntigravityStarter{} }

// newReplier sends a reply to a Claude Code cloud session, in env.
func newReplier(env []string) linkhandler.CloudReplier { return cloud.Replier{Env: env} }
