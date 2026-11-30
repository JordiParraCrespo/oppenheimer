// Package agentmodel puts a session's model in the settings file of an agent
// CLI that takes no model on its command line, just before the agent starts:
// app.ModelSettings, keyed by the catalog's `launch.modelFile`.
package agentmodel

import (
	"log/slog"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Store is app.ModelSettings over each model file the catalog names. ZCode's
// provider file is the one there is (zcode.go).
type Store struct {
	// zcodeProviders is ZCode's personal provider file,
	// `~/.zcode/v2/provider_config.json`, whose `defaultModelSelection` a new
	// ZCode starts from.
	zcodeProviders string
	logger         *slog.Logger
	// mu holds one read-edit-write of a file at a time, so two sessions
	// starting together do not each write back what the other just read.
	mu sync.Mutex
}

var _ app.ModelSettings = (*Store)(nil)

// Options names the files the store edits.
type Options struct {
	// ZCodeProviders is ZCode's `provider_config.json`; empty leaves ZCode on
	// the model it had.
	ZCodeProviders string
	// Logger reports an edit that failed, which the session service drops
	// (app.ModelSettings is best-effort); nil is the process's default logger.
	Logger *slog.Logger
}

// New builds the store.
func New(opts Options) *Store {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Store{zcodeProviders: opts.ZCodeProviders, logger: logger}
}

// SetModel writes setting into the file it names (domain.ModelSetting.File).
// Best-effort: a file it cannot edit leaves the agent on the model it had,
// and is logged.
func (s *Store) SetModel(agent domain.Agent, setting domain.ModelSetting) error {
	var err error
	switch {
	case setting.File == "zcode" && s.zcodeProviders != "":
		err = s.setZCodeModel(setting)
	default:
		return nil
	}
	if err != nil {
		s.logger.Warn("could not set the agent's model; it starts on the one it had",
			slog.String("agent", string(agent)), slog.String("model", setting.Model), slog.Any("error", err))
	}
	return err
}
