// Package transcript reads a session's first message off the agent's own
// transcript, which is how a session launched with no task gets a name:
// the person typed the task into the terminal, and the CLI
// wrote it down. The PTY is never scraped for it. It also follows the
// transcript while a browser is attached, for the console's chat view
// (`follow.go`), compacting each line before it leaves the host
// (`claude_chat.go`).
//
// Each agent keeps its transcript its own way, so each has its own reader in
// its own file (`claude.go`); this file only picks one. An agent with none
// reports nothing, and its sessions keep their slug until they are renamed.
package transcript

import (
	"context"
	"log/slog"
	"regexp"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// conversationPattern is the name a session's conversation takes: the
// session's id, a UUID. Anything else is never put in a path.
var conversationPattern = regexp.MustCompile(`^[0-9A-Za-z-]{1,64}$`)

// agentReader is one agent's transcript: the first message a person sent in
// a conversation, or "" while there is none yet (an error is a transcript
// that is there and cannot be read); where the conversation's file is now,
// "" while there is none; and one of its lines as the chat view's entry, at
// most max bytes, or none for a line the chat does not show.
type agentReader interface {
	firstPrompt(conversation string) (string, error)
	path(conversation string) string
	chatEntry(line []byte, max int) ([]byte, bool)
}

// Reader is app.Transcripts over the files the agent CLIs keep, dispatching
// to the agent's own reader.
type Reader struct {
	agents map[domain.Agent]agentReader
	// chats is each agent's conversation file, for the chat view.
	chats  map[domain.Agent]chatSource
	logger *slog.Logger
	// statusDir is where `runner statusline` keeps each Claude Code
	// conversation's status (SaveStatus); empty follows none.
	statusDir string
	// filesDir is the runner's folder of session files, where each session's
	// shared files are kept (SaveShared); empty sends none.
	filesDir string

	// mu guards questions: each conversation's AskUserQuestion watch
	// (OpenQuestion), asked from the poll loop.
	mu        sync.Mutex
	questions map[string]*questionWatch
	// meters is each session's usage so far (Usage), asked from the poll
	// loop; mu guards the map, the loop alone reads a meter.
	meters map[string]*usageMeter

	// openCode is which OpenCode works in which conversation, for the chat.
	openCode *openCodeOwners
	// zcodeDB is ZCode's conversation database; "" follows none.
	zcodeDB string
	// hermes is Hermes' database, for the chat (`hermes.go`).
	hermes hermesSource
}

var _ app.Transcripts = (*Reader)(nil)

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

// New builds the reader.
func New(opts Options) *Reader {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	agents := map[domain.Agent]agentReader{}
	chats := map[domain.Agent]chatSource{}
	if opts.ClaudeProjects != "" {
		claude := claudeReader{projects: opts.ClaudeProjects, statusDir: opts.StatusDir, paths: newClaudePaths()}
		agents[domain.AgentClaude] = claude
		chats[domain.AgentClaude] = claude
	}
	if opts.CodexSessions != "" {
		chats[domain.AgentCodex] = codexSource{sessions: opts.CodexSessions, heads: newCodexHeads()}
	}
	if opts.GrokSessions != "" {
		chats[domain.AgentGrok] = grokSource{sessions: opts.GrokSessions}
	}
	if opts.QwenProjects != "" {
		chats[domain.AgentQwen] = qwenSource{projects: opts.QwenProjects}
	}
	if opts.AntigravityHome != "" {
		chats[domain.AgentAntigravity] = antigravitySource{home: opts.AntigravityHome}
	}
	return &Reader{
		agents: agents, chats: chats, logger: logger, statusDir: opts.StatusDir, filesDir: opts.FilesDir,
		openCode: newOpenCodeOwners(), zcodeDB: opts.ZCodeDatabase, hermes: hermesSource{db: opts.HermesState},
	}
}

// ServedConversation implements app.Transcripts: OpenCode's, through its
// own event stream (openCodeOwners).
func (r *Reader) ServedConversation(ctx context.Context, session domain.Session) string {
	if !session.Agent.ServesConversation() || session.Launch.Server == nil {
		return ""
	}
	return r.openCode.served(ctx, *session.Launch.Server)
}

// CurrentConversation implements app.Transcripts: Claude Code's and Qwen
// Code's, by the same rule each one's chat follows (claudeReader.conversation,
// qwenSource.conversation), so the session keeps and resumes the
// conversation the chat shows.
func (r *Reader) CurrentConversation(session domain.Session) string {
	if qwen, ok := r.chats[domain.AgentQwen].(qwenSource); ok && session.Agent == domain.AgentQwen {
		if current := qwen.conversation(session); current != "" {
			return current
		}
		return session.Launch.Conversation
	}
	claude, ok := r.agents[domain.AgentClaude].(claudeReader)
	if session.Agent != domain.AgentClaude || !ok {
		return ""
	}
	return claude.conversation(session)
}

// SavedConversation implements app.Transcripts: Qwen Code's, whose
// `--resume <id>` exits until the conversation's file exists.
func (r *Reader) SavedConversation(session domain.Session) domain.Saving {
	qwen, ok := r.chats[domain.AgentQwen].(qwenSource)
	if !ok || session.Agent != domain.AgentQwen {
		return domain.SavingUnknown
	}
	return qwen.saved(session.Launch.Conversation)
}

// Teleported implements app.Transcripts. Only Claude Code teleports.
func (r *Reader) Teleported(agent domain.Agent, dir string, since time.Time) string {
	reader, ok := r.agents[agent]
	if !ok || agent != domain.AgentClaude {
		return ""
	}
	claude, ok := reader.(claudeReader)
	if !ok {
		return ""
	}
	return claude.conversationIn(dir, since)
}

// FirstPrompt implements app.Transcripts.
func (r *Reader) FirstPrompt(agent domain.Agent, conversation string) string {
	reader, ok := r.agents[agent]
	if !ok || !conversationPattern.MatchString(conversation) {
		return ""
	}
	text, err := reader.firstPrompt(conversation)
	if err != nil {
		r.logger.Debug("could not read the session's transcript",
			slog.String("agent", string(agent)), slog.String("conversation", conversation), slog.Any("error", err))
		return ""
	}
	return text
}
