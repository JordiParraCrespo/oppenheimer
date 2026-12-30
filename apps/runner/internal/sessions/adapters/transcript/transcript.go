// Package transcript reads the conversations the coding agents keep on this
// host: a session's first message, which is how one launched with no task
// gets a name (the person typed the task into the terminal, and the CLI wrote
// it down; the PTY is never scraped for it), the conversation itself while a
// browser is attached, for the console's chat view (`follow.go`), a page of
// it on request (`page.go`), and what it used (`usage.go`).
//
// Each agent keeps its transcript its own way, so each has its own reader,
// under the contract in `chat`. This package's own files name no agent:
// `agents.go` lists them, and everything else asks the one a session runs for
// what it offers. An agent with no reader reports nothing, and its sessions
// keep their slug until they are renamed.
package transcript

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Reader is app.Transcripts over the files the agent CLIs keep, dispatching
// to the agent's own reader.
type Reader struct {
	// agents is each agent's reader. What it offers is found by asking it for
	// an interface of the contract (`chat`).
	agents map[domain.Agent]any
	logger *slog.Logger
	// statusDir is where `runner statusline` keeps the status of each
	// conversation whose agent has a status line (SaveStatus); empty follows
	// none.
	statusDir string
	// filesDir is the runner's folder of session files, where each session's
	// shared files are kept (SaveShared); empty sends none.
	filesDir string

	// previews keeps the image previews lately made for a chat, over every
	// attachment.
	previews *previewCache

	// mu guards meters, each session's usage so far (Usage), asked from the
	// poll loop; the loop alone reads a meter.
	mu     sync.Mutex
	meters map[string]*usageMeter
}

var _ app.Transcripts = (*Reader)(nil)

// New builds the reader.
func New(opts Options) *Reader {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Reader{agents: agentReaders(opts), logger: logger, statusDir: opts.StatusDir, filesDir: opts.FilesDir, previews: &previewCache{}}
}

// ServedConversation implements app.Transcripts: the one the agent's own API
// names (chat.ServedReader).
func (r *Reader) ServedConversation(ctx context.Context, session domain.Session) string {
	if agent, ok := r.agents[session.Agent].(chat.ServedReader); ok {
		return agent.ServedConversation(ctx, session)
	}
	return ""
}

// CurrentConversation implements app.Transcripts, by the same rule the
// agent's chat follows (chat.CurrentReader), so the session keeps and resumes
// the conversation the chat shows.
func (r *Reader) CurrentConversation(session domain.Session) string {
	if agent, ok := r.agents[session.Agent].(chat.CurrentReader); ok {
		return agent.CurrentConversation(session)
	}
	return ""
}

// SavedConversation implements app.Transcripts (chat.SavedReader).
func (r *Reader) SavedConversation(session domain.Session) domain.Saving {
	if agent, ok := r.agents[session.Agent].(chat.SavedReader); ok {
		return agent.SavedConversation(session)
	}
	return domain.SavingUnknown
}

// Teleported implements app.Transcripts (chat.TeleportReader).
func (r *Reader) Teleported(agent domain.Agent, dir string, since time.Time) string {
	if reader, ok := r.agents[agent].(chat.TeleportReader); ok {
		return reader.Teleported(dir, since)
	}
	return ""
}

// OpenQuestion implements app.Transcripts (chat.QuestionReader).
func (r *Reader) OpenQuestion(agent domain.Agent, conversation string) (domain.Decision, bool) {
	reader, ok := r.agents[agent].(chat.QuestionReader)
	if !ok || !chat.ConversationPattern.MatchString(conversation) {
		return domain.Decision{}, false
	}
	return reader.OpenQuestion(conversation)
}

// OpenCommands implements app.Transcripts (chat.CommandReader).
func (r *Reader) OpenCommands(agent domain.Agent, conversation string) []string {
	reader, ok := r.agents[agent].(chat.CommandReader)
	if !ok || !chat.ConversationPattern.MatchString(conversation) {
		return nil
	}
	return reader.OpenCommands(conversation)
}

// FirstPrompt implements app.Transcripts (chat.PromptReader).
func (r *Reader) FirstPrompt(agent domain.Agent, conversation string) string {
	reader, ok := r.agents[agent].(chat.PromptReader)
	if !ok || !chat.ConversationPattern.MatchString(conversation) {
		return ""
	}
	text, err := reader.FirstPrompt(conversation)
	if err != nil {
		r.logger.Debug("could not read the session's transcript",
			slog.String("agent", string(agent)), slog.String("conversation", conversation), slog.Any("error", err))
		return ""
	}
	return text
}
