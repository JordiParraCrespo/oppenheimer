package cloud

import (
	"context"
	"os"
	"strings"
	"testing"
)

// TestLiveStartWithTheRealCLI starts a real cloud session with this machine's
// own `claude`, signed in to claude.ai, from a checkout of a GitHub repository
// the account can reach. It is opt-in: it creates a session on that account.
//
//	OPPENHEIMER_CLOUD_LIVE_DIR=/path/to/a/checkout go test -run Live ./internal/sessions/adapters/cloud/
func TestLiveStartWithTheRealCLI(t *testing.T) {
	dir := os.Getenv("OPPENHEIMER_CLOUD_LIVE_DIR")
	if dir == "" {
		t.Skip("set OPPENHEIMER_CLOUD_LIVE_DIR to a checkout to start a real cloud session")
	}
	started, err := Starter{}.Start(context.Background(), dir,
		"Oppenheimer runner live test: reply with the single word OK and change nothing.", nil)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if !strings.HasPrefix(started.ID, "session_") || started.URL != "https://claude.ai/code/"+started.ID {
		t.Fatalf("started = %+v", started)
	}
	t.Logf("started %s (%q) at %s", started.ID, started.Title, started.URL)
}

// TestLiveAntigravityStartWithTheRealCLI starts a real Remote Agents
// conversation with this machine's own `agy`. It is opt-in: it creates a
// conversation on the signed-in Google account.
//
//	OPPENHEIMER_ANTIGRAVITY_LIVE_PROJECT=oppenheimer go test -v -run TestLiveAntigravity ./internal/sessions/adapters/cloud/
func TestLiveAntigravityStartWithTheRealCLI(t *testing.T) {
	project := os.Getenv("OPPENHEIMER_ANTIGRAVITY_LIVE_PROJECT")
	if project == "" {
		t.Skip("set OPPENHEIMER_ANTIGRAVITY_LIVE_PROJECT to a remote project name to start a real Antigravity conversation")
	}
	args := []string{
		"--model", "gemini-4-neon",
		"--effort", "high",
		"--remote-agent", "--project=" + project,
		"--prompt-interactive", "Oppenheimer runner live test: reply with the single word OK and change nothing.",
	}
	started, err := AntigravityStarter{}.Start(context.Background(), args)
	if err != nil {
		t.Fatalf("Start: %v", err)
	}
	if started.ID == "" || started.URL != AntigravityHome {
		t.Fatalf("started = %+v", started)
	}
	t.Logf("started %s at %s", started.ID, started.URL)
}
