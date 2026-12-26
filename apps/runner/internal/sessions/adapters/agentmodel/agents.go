package agentmodel

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel/setting"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/zcode"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Options names the files the store edits.
type Options struct {
	// ZCodeProviders is ZCode's `provider_config.json`; empty leaves ZCode on
	// the model it had.
	ZCodeProviders string
	// Logger reports an edit that failed, which the session service drops
	// (app.ModelSettings is best-effort); nil is the process's default logger.
	Logger *slog.Logger
}

// setters is each agent whose model goes in its settings: the one list of
// them.
func setters(opts Options) map[domain.Agent]setting.Setter {
	agents := map[domain.Agent]setting.Setter{}
	if opts.ZCodeProviders != "" {
		agents[domain.AgentZCode] = zcode.Model{Providers: opts.ZCodeProviders}
	}
	return agents
}
