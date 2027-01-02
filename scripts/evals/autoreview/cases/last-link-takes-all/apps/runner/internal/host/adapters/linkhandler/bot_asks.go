package linkhandler

import (
	"context"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// AskBridge carries the questions a bot's turn has for the person (`runner bot
// ask`) to the control plane, and their answers back. One serves the daemon:
// each account's link handler attaches itself and registers the turns it runs,
// and the socket's route asks through it.
type AskBridge struct {
	mu   sync.Mutex
	port link.Port
	// turns is the command id of the running turn of each bot's home.
	turns map[string]string
	// waiting is each question sent and not answered yet, by its id.
	waiting map[string]askWait
}

type askWait struct {
	commandID string
	answer    chan string
}

// NewAskBridge is the daemon's bridge, with no link until a handler attaches.
func NewAskBridge() *AskBridge {
	return &AskBridge{turns: map[string]string{}, waiting: map[string]askWait{}}
}

// WithAsks lets the turns this handler runs ask the person, through bridge.
func (h *Handler) WithAsks(bridge *AskBridge) *Handler {
	bridge.attach(h.port)
	h.asks = bridge
	return h
}

func (b *AskBridge) attach(port link.Port) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.port = port
}

// opened registers a home's running turn; the func it answers ends it, and the
// questions of it still waiting.
func (b *AskBridge) opened(home, commandID string) func() {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.turns[home] = commandID
	return func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if b.turns[home] == commandID {
			delete(b.turns, home)
		}
		for id, wait := range b.waiting {
			if wait.commandID == commandID {
				delete(b.waiting, id)
				close(wait.answer)
			}
		}
	}
}

// answered hands the person's answer to the question; one nobody waits for is dropped.
func (b *AskBridge) answered(questionID, answer string) {
	b.mu.Lock()
	wait, ok := b.waiting[questionID]
	delete(b.waiting, questionID)
	b.mu.Unlock()
	if ok {
		wait.answer <- answer
	}
}

// Ask sends one question on the home's running turn and waits for its answer.
func (b *AskBridge) Ask(ctx context.Context, home, question string) (string, error) {
	questionID, err := newRequestID()
	if err != nil {
		return "", err
	}
	answer := make(chan string, 1)
	b.mu.Lock()
	commandID, running := b.turns[home]
	port := b.port
	if running && port != nil {
		b.waiting[questionID] = askWait{commandID: commandID, answer: answer}
	}
	b.mu.Unlock()
	if !running || port == nil {
		return "", domain.ErrBotToolsNoTurn
	}
	defer func() {
		b.mu.Lock()
		delete(b.waiting, questionID)
		b.mu.Unlock()
	}()
	if err := port.Send(link.BotAsk{
		Type: link.TypeBotAsk, CommandID: commandID, QuestionID: questionID, Question: question,
	}); err != nil {
		return "", domain.ErrBotToolsNoAnswer.WithCause(err)
	}
	select {
	case said, ok := <-answer:
		if !ok {
			return "", domain.ErrBotToolsNoTurn
		}
		return said, nil
	case <-ctx.Done():
		return "", domain.ErrBotToolsNoAnswer.WithCause(ctx.Err())
	}
}
