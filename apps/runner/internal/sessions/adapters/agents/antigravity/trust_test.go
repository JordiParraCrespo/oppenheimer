package antigravity_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust/trusttest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func antigravitySettings(t *testing.T, path string) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var settings map[string]any
	if err := json.Unmarshal(raw, &settings); err != nil {
		t.Fatalf("settings.json no longer parses: %v\n%s", err, raw)
	}
	return settings
}

// Without the session's folder in `trustedWorkspaces` agy opens on "Do you
// trust the contents of this project?" in a terminal nobody may be watching.
// The file is the person's own: their other keys and folders survive.
func TestTrustMarksTheFolderForAntigravityAndKeepsTheFile(t *testing.T) {
	settings := filepath.Join(t.TempDir(), "settings.json")
	work := trusttest.WorkDir(t)
	before := `{"model":"gemini-4-neon","trustedWorkspaces":["/elsewhere"]}`
	if err := os.WriteFile(settings, []byte(before), 0o640); err != nil {
		t.Fatal(err)
	}
	store := agenttrust.New(agenttrust.Options{AntigravitySettings: settings})

	for range 2 {
		if err := store.Trust(domain.AgentAntigravity, work); err != nil {
			t.Fatal(err)
		}
	}

	after := antigravitySettings(t, settings)
	if after["model"] != "gemini-4-neon" {
		t.Fatalf("lost the person's settings: %v", after)
	}
	trusted, _ := after["trustedWorkspaces"].([]any)
	if len(trusted) != 2 || trusted[0] != "/elsewhere" || trusted[1] != work {
		t.Fatalf("trustedWorkspaces = %v, want [/elsewhere %s] (once)", trusted, work)
	}
	if info, _ := os.Stat(settings); info.Mode().Perm() != 0o640 {
		t.Fatalf("mode = %v, want the file's own", info.Mode().Perm())
	}
}

// A first run on a host where agy has never saved a setting.
func TestTrustWritesAntigravitySettingsWhenThereAreNone(t *testing.T) {
	settings := filepath.Join(t.TempDir(), "antigravity-cli", "settings.json")
	work := trusttest.WorkDir(t)

	if err := agenttrust.New(agenttrust.Options{AntigravitySettings: settings}).Trust(domain.AgentAntigravity, work); err != nil {
		t.Fatal(err)
	}

	trusted, _ := antigravitySettings(t, settings)["trustedWorkspaces"].([]any)
	if len(trusted) != 1 || trusted[0] != work {
		t.Fatalf("trustedWorkspaces = %v, want [%s]", trusted, work)
	}
}

// A settings file agy could not read either is left as it is, never replaced
// by one holding only the trust entry.
func TestTrustLeavesAnUnreadableAntigravitySettingsFileAlone(t *testing.T) {
	settings := filepath.Join(t.TempDir(), "settings.json")
	before := `{"model": "gemini-4-neon",`
	if err := os.WriteFile(settings, []byte(before), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := agenttrust.New(agenttrust.Options{AntigravitySettings: settings}).Trust(domain.AgentAntigravity, trusttest.WorkDir(t)); err == nil {
		t.Fatal("trusted through a file that does not parse")
	}
	if after, _ := os.ReadFile(settings); string(after) != before {
		t.Fatalf("rewrote an unreadable file:\n%s", after)
	}
}
