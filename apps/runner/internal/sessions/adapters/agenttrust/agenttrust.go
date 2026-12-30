// Package agenttrust tells an agent CLI that a session's folder is one it may
// work in, so the CLI's "do you trust the files in this folder?" question is
// already answered when the session opens.
package agenttrust

import (
	"errors"
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Store is app.Trust and app.OwnInstructions, asked of the session's own
// agent (`agents.go` lists them). An agent whose CLI has no such question this
// runner answers yet is left alone.
type Store struct {
	// agents is what each agent offers, found by asking it for an interface
	// of the contract (`trust`).
	agents map[domain.Agent]any
	logger *slog.Logger
}

// New builds the store.
func New(opts Options) *Store {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Store{agents: trusters(opts), logger: logger}
}

// Trust implements app.Trust: it records dir as accepted, in the agent's own
// file (trust.File says how that file is read and written).
func (s *Store) Trust(agent domain.Agent, dir string) error {
	truster, ok := s.agents[agent].(trust.Truster)
	if !ok {
		return nil
	}
	err := truster.Trust(dir)
	if err != nil {
		s.logger.Warn("could not mark the session folder trusted; the agent will ask",
			slog.String("agent", string(agent)), slog.String("dir", dir), slog.Any("error", err))
	}
	return err
}

// OwnInstructions implements app.OwnInstructions; "" for an agent whose own
// instructions a launch does not replace.
func (s *Store) OwnInstructions(agent domain.Agent, dir string) string {
	if reader, ok := s.agents[agent].(trust.InstructionsReader); ok {
		return reader.OwnInstructions(dir)
	}
	return ""
}

// Forget drops what the agents keep about dir, a folder about to be removed
// that nothing will open again (a cloud start's scratch checkout), so each one
// does not leave more behind. Best-effort: a failure is logged, and leaves
// only litter.
func (s *Store) Forget(dir string) {
	for name, agent := range s.agents {
		forgetter, ok := agent.(trust.Forgetter)
		if !ok {
			continue
		}
		if err := forgetter.Forget(dir); err != nil {
			s.logger.Warn("could not drop all an agent keeps about a removed folder",
				slog.String("agent", string(name)), slog.String("dir", dir), slog.Any("error", err))
		}
	}
}

// KeepCloudSettingsLocal answers, with a no, the question an agent asks before
// it sends this machine's settings to its cloud sessions, where the person has
// not answered it, so a cloud start with nobody at the terminal is not held.
func (s *Store) KeepCloudSettingsLocal() error {
	var failed error
	for name, agent := range s.agents {
		keeper, ok := agent.(trust.CloudSettingsKeeper)
		if !ok {
			continue
		}
		if err := keeper.KeepCloudSettingsLocal(); err != nil {
			s.logger.Warn("could not answer the agent's cloud settings question; it will ask",
				slog.String("agent", string(name)), slog.Any("error", err))
			failed = errors.Join(failed, err)
		}
	}
	return failed
}
