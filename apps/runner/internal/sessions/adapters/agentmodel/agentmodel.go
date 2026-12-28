// Package agentmodel puts a session's model in the settings file of an agent
// CLI that takes no model on its command line, just before the agent starts:
// app.ModelSettings, asked of the session's own agent.
package agentmodel

import (
	"log/slog"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel/setting"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Store is app.ModelSettings over each agent whose settings hold its model
// (`agents.go` lists them).
type Store struct {
	agents map[domain.Agent]setting.Setter
	logger *slog.Logger
	// mu holds one read-edit-write of a file at a time, so two sessions
	// starting together do not each write back what the other just read.
	mu sync.Mutex
}

var _ app.ModelSettings = (*Store)(nil)

// New builds the store.
func New(opts Options) *Store {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Store{agents: setters(opts), logger: logger}
}

// SetModel writes chosen into the settings of agent, when its catalog entry
// names a file for it (domain.ModelSetting.File). Best-effort: a file it
// cannot edit leaves the agent on the model it had, and is logged.
func (s *Store) SetModel(agent domain.Agent, chosen domain.ModelSetting) error {
	setter, ok := s.agents[agent]
	if !ok || chosen.File == "" {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	err := setter.SetModel(chosen)
	if err != nil {
		s.logger.Warn("could not set the agent's model; it starts on the one it had",
			slog.String("agent", string(agent)), slog.String("model", chosen.Model), slog.Any("error", err))
	}
	return err
}
