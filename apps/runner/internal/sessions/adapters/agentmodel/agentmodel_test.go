package agentmodel_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agentmodel"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session's model reaches the settings of its own agent and no other's.
// Regression: an agent left off the list, whose sessions start on whatever
// model its last one was given.
func TestSetModelAsksTheSessionsOwnAgent(t *testing.T) {
	// Not a provider file ZCode wrote, so its setter refuses it once asked.
	path := filepath.Join(t.TempDir(), "provider_config.json")
	if err := os.WriteFile(path, []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	store := agentmodel.New(agentmodel.Options{ZCodeProviders: path})
	setting := domain.ModelSetting{File: "zcode", Model: "GLM-5.3"}
	if err := store.SetModel(domain.AgentZCode, setting); err == nil {
		t.Error("ZCode's settings were never asked for")
	}
	if err := store.SetModel(domain.AgentCodex, setting); err != nil {
		t.Errorf("Codex's model went to ZCode's settings: %v", err)
	}
}
