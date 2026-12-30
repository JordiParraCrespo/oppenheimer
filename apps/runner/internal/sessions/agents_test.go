package sessions

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// An account with homes of its own trusts folders in its own Claude Code,
// and one without in the person's. Crossed, a cloud start of one account
// writes into the other's settings, and its own CLI still asks.
func TestAnAccountTrustsFoldersInItsOwnHome(t *testing.T) {
	system, own := filepath.Join(t.TempDir(), "claude.json"), filepath.Join(t.TempDir(), "claude.json")
	readers := newAgentReaders(Dirs{}, AgentFiles{ClaudeConfig: system}, func(account string) (AgentFiles, bool) {
		return AgentFiles{ClaudeConfig: own}, account == "acct_b"
	}, nil)

	for account, folder := range map[string]string{"acct_a": "/work/of-a", "acct_b": "/work/of-b"} {
		if err := readers.trust(account).Trust(domain.AgentClaude, folder); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string]string{system: "/work/of-a", own: "/work/of-b"} {
		content, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(content), want) || strings.Count(string(content), "/work/") != 1 {
			t.Errorf("%s holds %s, want only %s", path, content, want)
		}
	}
	if first, again := readers.trust("acct_b"), readers.trust("acct_b"); first != again {
		t.Error("an account's readers are built again on every ask, which loses what they keep")
	}
}
