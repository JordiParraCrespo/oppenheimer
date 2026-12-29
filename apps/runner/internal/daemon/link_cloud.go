package daemon

import (
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// startCloud builds the sessions the account starts in their agent's cloud.
func (h *linkHandler) startCloud() {
	d := h.daemon
	opts := sessions.CloudOptions{
		Account:  h.account(),
		StateDir: d.Paths.State(),

		Claude:      h.claudeCloud,
		Codex:       h.codexCloud,
		Antigravity: d.AntigravityCloud,
		Unseal:      h.unseal,
		Lend: func(commandID, token string, expiresAt time.Time) (string, func()) {
			// Git asks the broker for this token by this name: there is no
			// session on the host for a credential ask to name.
			id := preparePrefix + commandID
			h.credentials.Hold(id, token, expiresAt)
			return id, func() { h.credentials.Forget(id) }
		},
		Reporter: h.reporter,
		Steps: func(sessionID string) func(sessionsdomain.StageEvent) {
			return newStartSteps(
				func(p link.SessionStepPayload) { h.reporter.Append(sessionID, link.SessionStepKind, p) },
				nil, time.Now,
			).stage
		},
		Failed: func(commandID, sessionID string, err error) {
			h.fail(commandID, err)
			h.reporter.Append(sessionID, "session.failed", failurePayload(err))
		},
		Logger: h.logger,
	}
	if opts.Antigravity == nil {
		opts.Antigravity = sessions.NewAntigravityCloud()
	}
	if d.Worktrees != nil {
		opts.Worktrees = d.Worktrees
	}
	if d.WorkFolder != nil {
		opts.WorkFolder = d.WorkFolder
	}
	h.cloud = sessions.NewCloudSessions(opts)
}

// claudeCloud is `claude --cloud` as this link's account runs it: on its own
// Claude Code home and sign-in, unless the account keeps the system homes.
func (h *linkHandler) claudeCloud() sessions.ClaudeCloud {
	return h.daemon.ClaudeCloud(h.account(), h.daemon.Homes.EnvList(h.account()))
}

// codexCloud is Codex cloud with the account's own ChatGPT sign-in, in its
// own Codex home.
func (h *linkHandler) codexCloud() sessions.CodexCloud {
	if h.daemon.CodexCloud != nil {
		return h.daemon.CodexCloud
	}
	home := ""
	if h.daemon.Homes != nil {
		home = h.daemon.Homes.Home(h.account(), sessionsdomain.AgentCodex)
	}
	return sessions.NewCodexCloud(home)
}
