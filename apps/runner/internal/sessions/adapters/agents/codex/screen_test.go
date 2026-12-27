package codex_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Codex writes the person's prompt into its title, so words in a prompt must
// never read as a wait: only its own `[ ! ] Action Required` prefix does.
func TestTheTitleWaitsOnlyOnItsOwnPrefix(t *testing.T) {
	classifier := manifest.New(manifest.Options{})
	working := screen(t, "working")
	for _, tc := range []struct {
		title string
		want  domain.State
	}{
		{"[ ! ] Action Required | go | work", domain.StateBlocked},
		{"[ . ] Action Required | go | work", domain.StateBlocked},
		{"_ fix the Action Required banner | work", domain.StateWorking},
		{"fix the action required banner | work", domain.StateWorking},
	} {
		if got, _ := classifier.Classify(app.Screen{Body: working, Title: tc.title}, domain.AgentCodex); got != tc.want {
			t.Errorf("title %q = %q, want %q", tc.title, got, tc.want)
		}
	}
}

// A terminal that drops the title still shows the prompt on screen.
func TestWaitingReadsAsBlockedWithoutItsTitle(t *testing.T) {
	classifier := manifest.New(manifest.Options{})
	for _, name := range []string{"blocked-approval", "blocked-question"} {
		if got, _ := classifier.Classify(app.Screen{Body: screen(t, name)}, domain.AgentCodex); got != domain.StateBlocked {
			t.Fatalf("%s without a title = %q, want blocked", name, got)
		}
	}
}

func screen(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", "screens", name+".txt"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}
