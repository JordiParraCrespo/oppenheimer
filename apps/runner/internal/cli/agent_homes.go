package cli

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// systemHomesFile records, in the runner home, the one account whose agents
// use the person's own homes (`~/.claude`, `~/.codex`): the logins that were
// on the machine before it served several accounts.
const systemHomesFile = "agent-homes.json"

// systemHomes is systemHomesFile.
type systemHomes struct {
	Account string `json:"account"`
}

// agentHomes is where each account's agents keep their homes, their logins
// included. One account, the first this machine was paired with, keeps the
// system homes, so the logins already on it keep working. Every other
// account's agents get homes of their own, under its identity's folder
// (`identities/<account>/agents/<agent>`), set on its sessions through each
// agent's catalog variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, …). A
// company's subscription therefore never runs a personal session.
//
// Which account keeps the system homes is written down the first time it is
// asked and never moves: an account paired later, or one that becomes first
// when that one is unpaired, gets homes of its own, never the logins another
// account left behind.
type agentHomes struct {
	paths      Paths
	identities *pairapp.Identities

	mu      sync.Mutex
	system  *systemHomes
	readers map[string]sessionsapp.AccountReaders
	shared  sessionsapp.AccountReaders
}

func newAgentHomes(paths Paths, identities *pairapp.Identities, shared sessionsapp.AccountReaders) *agentHomes {
	return &agentHomes{paths: paths, identities: identities, shared: shared, readers: map[string]sessionsapp.AccountReaders{}}
}

// systemAccount is the account that keeps the system homes, recording the
// first paired one when none is recorded yet; "" while the machine is paired
// with none.
func (h *agentHomes) systemAccount() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.system != nil {
		return h.system.Account
	}
	path := filepath.Join(h.paths.Home, systemHomesFile)
	raw, err := os.ReadFile(path) //nolint:gosec // the runner's own file
	if err == nil {
		var recorded systemHomes
		if json.Unmarshal(raw, &recorded) == nil && recorded.Account != "" {
			h.system = &recorded
			return recorded.Account
		}
	}
	// A record that is there but cannot be read names nobody: it is never
	// written again over, where it could hand the system homes to an
	// account that was not first.
	if !errors.Is(err, os.ErrNotExist) {
		return ""
	}
	if h.identities == nil {
		return ""
	}
	accounts, err := h.identities.Accounts()
	if err != nil || len(accounts) == 0 {
		return ""
	}
	recorded := systemHomes{Account: accounts[0]}
	raw, _ = json.Marshal(recorded)
	if err := writePrivate(path, raw); err != nil {
		return ""
	}
	h.system = &recorded
	return recorded.Account
}

// Own reports whether account's agents have homes of their own: every
// paired account but the one that keeps the system homes. A session that
// names no account (one an older runner made that none claimed) runs on the
// system homes, as it did.
func (h *agentHomes) Own(account string) bool {
	if account == "" {
		return false
	}
	return account != h.systemAccount()
}

// dir is account's home for agent.
func (h *agentHomes) dir(account string, agent sessionsdomain.Agent) string {
	return filepath.Join(h.paths.Home, "identities", account, "agents", agent.CatalogID())
}

// Env is the environment that points every agent with a home variable at
// account's own homes, each directory made 0700; nil for an account on the
// system homes. A home that cannot be made is still named: the agent then
// fails on it, where leaving its variable out would run it on the system
// homes, another account's login.
func (h *agentHomes) Env(account string) map[string]string {
	if !h.Own(account) {
		return nil
	}
	env := map[string]string{}
	for _, agent := range sessionsdomain.AgentsWithHomes() {
		dir := h.dir(account, agent)
		_ = os.MkdirAll(dir, 0o700)
		env[agent.ConfigDirEnv()] = dir
	}
	return env
}

// EnvList is Env as `NAME=value` lines, sorted, for a command's environment.
func (h *agentHomes) EnvList(account string) []string {
	env := h.Env(account)
	out := make([]string, 0, len(env))
	for name, value := range env {
		out = append(out, name+"="+value)
	}
	sort.Strings(out)
	return out
}

// Home is account's home for agent, "" for an account on the system homes
// or an agent no variable moves.
func (h *agentHomes) Home(account string, agent sessionsdomain.Agent) string {
	if !h.Own(account) || agent.ConfigDirEnv() == "" {
		return ""
	}
	return h.dir(account, agent)
}

// Readers is the sessions service's Options.Readers: the adapters that read
// account's own homes, built once per account. ZCode and Antigravity keep
// one home per machine whatever the account (no variable moves it), so
// their readers stay the shared ones.
func (h *agentHomes) Readers(account string) (sessionsapp.AccountReaders, bool) {
	if !h.Own(account) {
		return sessionsapp.AccountReaders{}, false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if readers, ok := h.readers[account]; ok {
		return readers, true
	}
	claude := h.dir(account, sessionsdomain.AgentClaude)
	codex := h.dir(account, sessionsdomain.AgentCodex)
	trust := agenttrust.New(agenttrust.Options{
		ClaudeConfig: filepath.Join(claude, ".claude.json"), ClaudeProjects: filepath.Join(claude, "projects"),
		CodexConfig:         filepath.Join(codex, "config.toml"),
		AntigravitySettings: antigravitySettings(h.paths),
	})
	transcripts := transcript.New(transcript.Options{
		ClaudeProjects:  filepath.Join(claude, "projects"),
		StatusDir:       StatusDir(h.paths),
		FilesDir:        h.paths.Files(),
		CodexSessions:   filepath.Join(codex, "sessions"),
		GrokSessions:    filepath.Join(h.dir(account, sessionsdomain.AgentGrok), "sessions"),
		QwenProjects:    filepath.Join(h.dir(account, sessionsdomain.AgentQwen), "projects"),
		ZCodeDatabase:   zcodeDatabase(h.paths),
		HermesState:     filepath.Join(h.dir(account, sessionsdomain.AgentHermes), "state.db"),
		AntigravityHome: antigravityHome(h.paths),
	})
	readers := sessionsapp.AccountReaders{
		Transcripts: transcripts, Trust: trust, ModelSettings: h.shared.ModelSettings, OwnInstructions: trust,
	}
	h.readers[account] = readers
	return readers, true
}

// TrustStore is account's own Claude Code and Codex trust store, nil for an
// account on the system homes.
func (h *agentHomes) TrustStore(account string) *agenttrust.Store {
	readers, ok := h.Readers(account)
	if !ok {
		return nil
	}
	store, _ := readers.Trust.(*agenttrust.Store)
	return store
}

// writePrivate writes a file 0600, atomically.
func writePrivate(path string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) //nolint:errcheck // best effort on the failure path
	if _, err := tmp.Write(content); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return errors.Join(os.Chmod(tmp.Name(), 0o600), os.Rename(tmp.Name(), path))
}
