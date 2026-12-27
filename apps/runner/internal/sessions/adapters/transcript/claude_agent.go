package transcript

import (
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// claudeAgent is Claude Code's reader under the contract (`chat`), over
// claudeReader, which keeps the names `claude.go` gives its methods until it
// moves to a folder of its own.
type claudeAgent struct {
	claudeReader
	questions *claudeQuestions
}

var (
	_ chat.Source         = claudeAgent{}
	_ chat.TurnCutter     = claudeAgent{}
	_ chat.PageSource     = claudeAgent{}
	_ chat.StatusSource   = claudeAgent{}
	_ chat.HeldSource     = claudeAgent{}
	_ chat.SubagentSource = claudeAgent{}
	_ chat.UsageSource    = claudeAgent{}
	_ chat.CurrentReader  = claudeAgent{}
	_ chat.TeleportReader = claudeAgent{}
	_ chat.PromptReader   = claudeAgent{}
	_ chat.QuestionReader = claudeAgent{}
)

// The names `claude.go` knows the contract's types by.
type (
	chatTranscriber = chat.Transcriber
	lineByLine      = chat.LineByLine
)

var conversationPattern = chat.ConversationPattern

func (c claudeAgent) Finder(session domain.Session) (func() string, bool) { return c.finder(session) }

func (c claudeAgent) Transcriber() chat.Transcriber { return c.transcriber() }

func (c claudeAgent) OpensTurn(line []byte) bool { return c.opensTurn(line) }

func (c claudeAgent) Held(session domain.Session) string { return c.held(session) }

func (c claudeAgent) StatusConversation(session domain.Session) string {
	return c.conversation(session)
}

func (c claudeAgent) CurrentConversation(session domain.Session) string {
	return c.conversation(session)
}

func (c claudeAgent) Teleported(dir string, since time.Time) string {
	return c.conversationIn(dir, since)
}

func (c claudeAgent) FirstPrompt(conversation string) (string, error) {
	return c.firstPrompt(conversation)
}

func (c claudeAgent) NewMeter() chat.LineMeter {
	return &claudeMeter{messages: map[string]*claudeCounted{}, calls: map[string]chat.ToolKey{}}
}

func (c claudeAgent) OpenQuestion(conversation string) (domain.Decision, bool) {
	return c.questions.open(conversation, c.path(conversation))
}
