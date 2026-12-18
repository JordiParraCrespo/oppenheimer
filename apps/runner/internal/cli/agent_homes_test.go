package cli

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	pairmemory "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"
	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func pairedMachine(t *testing.T, accounts ...string) (*pairapp.Identities, string) {
	t.Helper()
	home := t.TempDir()
	cp := pairmemory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	for _, account := range accounts {
		cp.Response.AccountID, cp.Response.HostID = account, "host_"+account
		if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
			Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
		}}); err != nil {
			t.Fatal(err)
		}
	}
	return identities, home
}

// The first account keeps the system homes, so its existing logins keep
// working; the second's sessions run on homes of their own, so a company's
// Claude or Codex subscription never runs a personal session. Breaking this
// puts both accounts' agents on one login.
func TestEachSessionsEnvironmentHasItsAccountsHomes(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	homes := newAgentHomes(Paths{Home: home}, identities, sessionsapp.AccountReaders{})

	if env := homes.Env("acct_a"); len(env) != 0 {
		t.Fatalf("the first account's sessions get homes %v; it keeps the system ones", env)
	}
	env := homes.Env("acct_b")
	for variable, agent := range map[string]string{"CLAUDE_CONFIG_DIR": "claude-code", "CODEX_HOME": "codex"} {
		want := filepath.Join(home, "identities", "acct_b", "agents", agent)
		if env[variable] != want {
			t.Fatalf("%s = %q, want %q", variable, env[variable], want)
		}
	}
	if _, ok := homes.Readers("acct_a"); ok {
		t.Fatal("the system-homes account got readers of its own")
	}
	if _, ok := homes.Readers("acct_b"); !ok {
		t.Fatal("an account with its own homes reads the system homes")
	}
}

// Which account keeps the system homes never moves: once it is unpaired,
// the account that is now first gets homes of its own, never the logins
// the first one left in ~/.claude.
func TestTheSystemHomesNeverPassToAnotherAccount(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	newAgentHomes(Paths{Home: home}, identities, sessionsapp.AccountReaders{}).Env("acct_a")
	if _, err := identities.Unpair(context.Background(), "acct_a"); err != nil {
		t.Fatal(err)
	}

	homes := newAgentHomes(Paths{Home: home}, identities, sessionsapp.AccountReaders{})
	if !homes.Own("acct_b") {
		t.Fatal("the account left after the first was unpaired took over the system homes")
	}
}

// `claude --cloud` and a cloud reply run on the link's account's sign-in.
func TestCloudStartsRunOnTheLinksAccountsHome(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	app := &App{Paths: Paths{Home: home}, Identities: identities}
	app.Homes = newAgentHomes(app.Paths, identities, sessionsapp.AccountReaders{})
	h := &linkHandler{app: app}

	h.identity.AccountID = "acct_b"
	starter, ok := h.cloudStarter().(cloud.Starter)
	if !ok || !strings.Contains(strings.Join(starter.Env, " "), "CLAUDE_CONFIG_DIR="+filepath.Join(home, "identities", "acct_b")) {
		t.Fatalf("B's cloud start runs with %v", starter.Env)
	}
	if codex, ok := h.codexCloud().(cloud.Codex); !ok || codex.Home != filepath.Join(home, "identities", "acct_b", "agents", "codex") {
		t.Fatalf("B's Codex cloud reads %+v", h.codexCloud())
	}

	h.identity.AccountID = "acct_a"
	if starter, _ := h.cloudStarter().(cloud.Starter); len(starter.Env) != 0 {
		t.Fatalf("A's cloud start moved off the system home: %v", starter.Env)
	}
}

// A home that cannot be made still names the account's own directory, so
// the agent fails on it rather than starting on the system homes, which
// hold another account's login.
func TestAHomeThatCannotBeMadeNeverFallsBackToTheSystemHomes(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	homes := newAgentHomes(Paths{Home: home}, identities, sessionsapp.AccountReaders{})
	homes.Env("acct_a")
	// A file where B's agents folder would be: no home can be made in it.
	if err := os.MkdirAll(filepath.Join(home, "identities", "acct_b"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "identities", "acct_b", "agents"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	env := homes.Env("acct_b")
	if env["CLAUDE_CONFIG_DIR"] == "" || env["CODEX_HOME"] == "" {
		t.Fatalf("B's homes could not be made and its variables were dropped: %v", env)
	}
}

// A record of which account keeps the system homes that cannot be read is
// not replaced: no account takes the system homes from it.
func TestAnUnreadableSystemHomesRecordGivesThemToNobody(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	if err := os.WriteFile(filepath.Join(home, systemHomesFile), []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	homes := newAgentHomes(Paths{Home: home}, identities, sessionsapp.AccountReaders{})
	if !homes.Own("acct_a") || !homes.Own("acct_b") {
		t.Fatal("an unreadable record handed the system homes to an account")
	}
}

// Every agent the catalog gives a home variable is one whose readers
// (Readers above) read that account's home, or one no reader reads at all.
// Breaking this: an agent that gains a home variable runs on the account's
// own home while its transcript is still read from the system homes,
// another account's conversation, or from nowhere.
func TestEveryAgentWithAHomeIsReadInThatHome(t *testing.T) {
	readInItsHome := map[sessionsdomain.Agent]bool{
		sessionsdomain.AgentClaude: true, sessionsdomain.AgentCodex: true, sessionsdomain.AgentGrok: true,
		sessionsdomain.AgentQwen: true, sessionsdomain.AgentHermes: true,
		// No reader reads Pi's or fx's home, on any account.
		sessionsdomain.AgentPi: true, sessionsdomain.AgentFx: true,
	}
	for _, agent := range sessionsdomain.AgentsWithHomes() {
		if !readInItsHome[agent] {
			t.Errorf("%s has a home variable (%s) but agentHomes.Readers does not read its home: wire it there, then list it here",
				agent, agent.ConfigDirEnv())
		}
	}
}
