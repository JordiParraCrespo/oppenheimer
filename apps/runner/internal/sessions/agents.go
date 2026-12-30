package sessions

import (
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// AgentFiles are the files the runner reads and writes of the agents
// themselves. An empty one is an agent the runner leaves alone there.
type AgentFiles struct {
	// ClaudeConfig is Claude Code's `.claude.json`, and ClaudeProjects its
	// `projects` folder.
	ClaudeConfig, ClaudeProjects string
	// CodexConfig is Codex's `config.toml`, and CodexSessions its `sessions`
	// folder.
	CodexConfig, CodexSessions string
	// GrokSessions, QwenProjects and HermesState are where each keeps its
	// conversations.
	GrokSessions, QwenProjects, HermesState string
	// ZCodeDatabase is ZCode's conversations, and ZCodeProviders the settings
	// its model is picked in.
	ZCodeDatabase, ZCodeProviders string
	// AntigravityHome is Antigravity's data folder, and AntigravitySettings
	// its settings.
	AntigravityHome, AntigravitySettings string
}

// agentReaders are the adapters over each account's own agent files, built
// once per account, and over the person's (system) for every account that has
// none of its own.
type agentReaders struct {
	dirs Dirs
	own  func(account string) (AgentFiles, bool)

	system app.AccountReaders

	mu       sync.Mutex
	accounts map[string]app.AccountReaders
}

func newAgentReaders(dirs Dirs, system AgentFiles, own func(string) (AgentFiles, bool), models app.ModelSettings) *agentReaders {
	r := &agentReaders{dirs: dirs, own: own, accounts: map[string]app.AccountReaders{}}
	r.system = r.over(system, models)
	return r
}

// over builds the adapters over one set of files. Models are the system's for
// every account: ZCode, the one agent that has them, keeps one home per
// machine, which no variable moves.
func (r *agentReaders) over(files AgentFiles, models app.ModelSettings) app.AccountReaders {
	trust := agenttrust.New(agenttrust.Options{
		ClaudeConfig: files.ClaudeConfig, ClaudeProjects: files.ClaudeProjects,
		CodexConfig: files.CodexConfig, AntigravitySettings: files.AntigravitySettings,
	})
	return app.AccountReaders{
		Transcripts: transcript.New(transcript.Options{
			ClaudeProjects:  files.ClaudeProjects,
			StatusDir:       r.dirs.Status,
			FilesDir:        r.dirs.Files,
			CodexSessions:   files.CodexSessions,
			GrokSessions:    files.GrokSessions,
			QwenProjects:    files.QwenProjects,
			ZCodeDatabase:   files.ZCodeDatabase,
			HermesState:     files.HermesState,
			AntigravityHome: files.AntigravityHome,
		}),
		Trust: trust, ModelSettings: models, OwnInstructions: trust,
	}
}

// of is account's own adapters, false for an account on the system homes.
func (r *agentReaders) of(account string) (app.AccountReaders, bool) {
	files, ok := r.own(account)
	if !ok {
		return app.AccountReaders{}, false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	readers, built := r.accounts[account]
	if !built {
		readers = r.over(files, r.system.ModelSettings)
		r.accounts[account] = readers
	}
	return readers, true
}

// trust is where account's Claude Code keeps the folders it was told to
// trust.
func (r *agentReaders) trust(account string) *agenttrust.Store {
	readers, ok := r.of(account)
	if !ok {
		readers = r.system
	}
	store, _ := readers.Trust.(*agenttrust.Store)
	return store
}
