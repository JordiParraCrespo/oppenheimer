package daemon

import (
	"path/filepath"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// personsHomes is every account on the person's own homes.
type personsHomes struct{}

func (personsHomes) EnvList(string) []string                  { return nil }
func (personsHomes) Home(string, sessionsdomain.Agent) string { return "" }

// ownHomes gives every account but the one it names homes of its own under it.
type ownHomes struct{ root, system string }

func (o ownHomes) EnvList(account string) []string {
	if account == o.system {
		return nil
	}
	return []string{"CLAUDE_CONFIG_DIR=" + o.Home(account, sessionsdomain.AgentClaude)}
}

func (o ownHomes) Home(account string, agent sessionsdomain.Agent) string {
	if account == o.system {
		return ""
	}
	return filepath.Join(o.root, account, string(agent))
}

// `claude --cloud` runs on the link's account's sign-in, and so does Codex
// cloud.
func TestCloudStartsRunOnTheLinksAccountsHome(t *testing.T) {
	homes := ownHomes{root: t.TempDir(), system: "acct_a"}
	var account string
	var env []string
	h := &linkHandler{daemon: &Daemon{Deps: Deps{
		Paths: layout.Paths{Home: t.TempDir()}, Homes: homes,
		ClaudeCloud: func(of string, with []string) sessions.ClaudeCloud {
			account, env = of, with
			return nil
		},
	}}}

	h.identity.AccountID = "acct_b"
	h.claudeCloud()
	if account != "acct_b" || !slices.Equal(env, homes.EnvList("acct_b")) {
		t.Fatalf("B's cloud start runs as %q with %v", account, env)
	}
	if codex, ok := h.codexCloud().(cloud.Codex); !ok || codex.Home != homes.Home("acct_b", sessionsdomain.AgentCodex) {
		t.Fatalf("B's Codex cloud reads %+v", h.codexCloud())
	}

	h.identity.AccountID = "acct_a"
	if h.claudeCloud(); account != "acct_a" || len(env) != 0 {
		t.Fatalf("A's cloud start moved off the system home: %q with %v", account, env)
	}
}
