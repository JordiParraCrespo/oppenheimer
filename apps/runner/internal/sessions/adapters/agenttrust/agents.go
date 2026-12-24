package agenttrust

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/codex"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Options names the files the store edits.
type Options struct {
	ClaudeConfig string
	// ClaudeProjects is Claude Code's `projects` folder, which Forget clears a
	// removed folder's conversations from; empty leaves it alone.
	ClaudeProjects string
	// CodexConfig is Codex's `config.toml`; empty leaves Codex to ask.
	CodexConfig string
	// AntigravitySettings is agy's `settings.json`; empty leaves agy to ask.
	AntigravitySettings string
	// Logger reports a mark that failed, which the session service drops
	// (app.Trust is best-effort); nil is the process's default logger.
	Logger *slog.Logger
}

// trusters is what each agent offers of the contract in `trust`: the one list
// of the agents whose CLI asks whether a folder is trusted.
func (s *Store) trusters(opts Options) map[domain.Agent]any {
	agents := map[domain.Agent]any{domain.AgentCodex: codex.NewConfig(opts.CodexConfig)}
	if opts.ClaudeConfig != "" {
		agents[domain.AgentClaude] = trustFunc(s.trustClaude)
	}
	if opts.AntigravitySettings != "" {
		agents[domain.AgentAntigravity] = antigravity.NewSettings(opts.AntigravitySettings)
	}
	return agents
}

// trustFunc is a trust.Truster for an agent whose answer this package still
// writes.
type trustFunc func(dir string) error

// Trust implements trust.Truster.
func (f trustFunc) Trust(dir string) error { return f(dir) }
