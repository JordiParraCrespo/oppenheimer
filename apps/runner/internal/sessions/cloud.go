package sessions

import (
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloudsessions"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

type (
	// CloudSessions starts one account's sessions in their agent's own cloud,
	// and follows the ones the host can.
	CloudSessions = cloudsessions.Handler
	// CloudOptions is what it starts them with.
	CloudOptions = cloudsessions.Options
	// CloudLedger is the cloud sessions this host started, on disk.
	CloudLedger = cloudsessions.Ledger

	// ClaudeCloud starts a task in Claude Code's cloud from a checkout.
	ClaudeCloud = cloudsessions.ClaudeCloud
	// CodexCloud starts threads in Codex cloud and reads where they stand.
	CodexCloud = cloudsessions.CodexCloud
	// AntigravityCloud opens a Remote Agents conversation.
	AntigravityCloud = cloudsessions.AntigravityCloud
)

// NewCloudSessions is an account's cloud sessions.
func NewCloudSessions(opts CloudOptions) *CloudSessions { return cloudsessions.New(opts) }

// NewCloudLedger is the ledger kept in stateDir.
func NewCloudLedger(stateDir string) CloudLedger { return cloudsessions.NewLedger(stateDir) }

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
