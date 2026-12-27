package transcript

import (
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/claude"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/codex"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/grok"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/hermes"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/opencode"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/qwen"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/zcode"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Options names the folders the readers look in. An empty one leaves that
// agent without a reader.
type Options struct {
	// ClaudeProjects is Claude Code's `projects/` folder,
	// `~/.claude/projects` or `$CLAUDE_CONFIG_DIR/projects`.
	ClaudeProjects string
	// StatusDir is where the runner's status line keeps what Claude Code
	// hands it, by conversation; empty sends no status beside the chat.
	StatusDir string
	// FilesDir is the runner's folder of session files, under which each
	// session keeps the files its agent shared (SaveShared); empty sends
	// none beside the chat.
	FilesDir string
	// CodexSessions is Codex's `sessions/` folder, `~/.codex/sessions` or
	// `$CODEX_HOME/sessions`, for the chat view.
	CodexSessions string
	// GrokSessions is Grok's `sessions/` folder, `~/.grok/sessions` or
	// `$GROK_HOME/sessions`, for the chat view.
	GrokSessions string
	// QwenProjects is Qwen Code's `projects/` folder, `~/.qwen/projects` or
	// `$QWEN_HOME/projects`, for the chat view.
	QwenProjects string
	// ZCodeDatabase is ZCode's conversation database,
	// `~/.zcode/cli/db/db.sqlite`, for the chat view.
	ZCodeDatabase string
	// HermesState is Hermes' database, `~/.hermes/state.db` or
	// `$HERMES_HOME/state.db`, for the chat view.
	HermesState string
	// AntigravityHome is Antigravity's data folder, `~/.gemini/antigravity-cli`,
	// for the chat view.
	AntigravityHome string
	// Logger reports a transcript that could not be read, which the session
	// service treats as none yet; nil is the process's default logger.
	Logger *slog.Logger
}

// agentReaders is the reader of each agent whose folder opts names: the one
// list of them. A new agent with a chat is a folder under `adapters/agents`
// and a line here.
func agentReaders(opts Options) map[domain.Agent]any {
	agents := map[domain.Agent]any{domain.AgentOpenCode: opencode.New()}
	if opts.ClaudeProjects != "" {
		agents[domain.AgentClaude] = claude.New(opts.ClaudeProjects, func(session string) string {
			return ReportedConversation(opts.StatusDir, session)
		})
	}
	if opts.CodexSessions != "" {
		agents[domain.AgentCodex] = codex.New(opts.CodexSessions)
	}
	if opts.GrokSessions != "" {
		agents[domain.AgentGrok] = grok.Conversations{Sessions: opts.GrokSessions}
	}
	if opts.QwenProjects != "" {
		agents[domain.AgentQwen] = qwen.Conversations{Projects: opts.QwenProjects}
	}
	if opts.AntigravityHome != "" {
		agents[domain.AgentAntigravity] = antigravity.Conversations{Home: opts.AntigravityHome}
	}
	if opts.ZCodeDatabase != "" {
		agents[domain.AgentZCode] = zcode.Conversations{Database: opts.ZCodeDatabase}
	}
	if opts.HermesState != "" {
		agents[domain.AgentHermes] = hermes.Conversations{State: opts.HermesState}
	}
	return agents
}
