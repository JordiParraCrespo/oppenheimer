package linkhandler

// A bot's Oppenheimer tools during its turn (`bot.turn` with `tools`):
// Claude Code starts `runner mcp`, which asks this daemon on its socket, and
// the bridge asks the control plane on the turn's own command id
// (`bot.tool.list`, `bot.tool.call`). The tools run in the control plane, as
// they always have; the host only carries the call.

import (
	"context"
	"crypto/rand"
	"fmt"
	"sync"
	"unicode/utf16"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// The protocol's limits on a call's name and Claude Code's id for it
// (`botToolCallSchema`); a longer id is left out, which only unties the
// call's cards from its step.
const (
	botToolNameMax  = 64
	botToolUseIDMax = 128
)

// ToolBridge carries a running turn's tool calls to the control plane and
// their answers back. One serves the daemon: the link handler registers each
// turn that has tools, and the socket's routes ask through it.
type ToolBridge struct {
	mu sync.Mutex
	// turns is the running turn of each home that has tools.
	turns map[string]toolTurn
	// waiting is each request sent and not answered yet, by its id.
	waiting map[string]toolWait
}

// toolTurn is a running turn and the link it came on: the account that sent the
// turn is the one that answers its tools, whichever accounts share the machine.
type toolTurn struct {
	commandID string
	port      link.Port
}

type toolWait struct {
	commandID string
	answer    chan toolAnswer
}

// toolAnswer is what the control plane said to one request.
type toolAnswer struct {
	listed *link.BotToolListed
	result *link.BotToolResult
}

// NewToolBridge is the daemon's bridge, with no turn until a handler opens one.
func NewToolBridge() *ToolBridge {
	return &ToolBridge{turns: map[string]toolTurn{}, waiting: map[string]toolWait{}}
}

// opened registers a home's running turn and the link it came on; the func it answers ends it, and
// every request of the turn still waiting is answered that the turn ended.
func (b *ToolBridge) opened(home, commandID string, port link.Port) func() {
	b.mu.Lock()
	b.turns[home] = toolTurn{commandID: commandID, port: port}
	b.mu.Unlock()
	return func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if b.turns[home].commandID == commandID {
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

// answered hands an answer to its request; one nobody waits for is dropped.
func (b *ToolBridge) answered(requestID string, answer toolAnswer) {
	b.mu.Lock()
	wait, ok := b.waiting[requestID]
	delete(b.waiting, requestID)
	b.mu.Unlock()
	if ok {
		wait.answer <- answer
	}
}

// List is the tools of the home's running turn.
func (b *ToolBridge) List(ctx context.Context, home string) ([]link.BotToolListedTools, error) {
	answer, err := b.ask(ctx, home, func(commandID, requestID string) any {
		return link.BotToolList{Type: link.TypeBotToolList, CommandID: commandID, RequestID: requestID}
	})
	if err != nil {
		return nil, err
	}
	if answer.listed != nil {
		return answer.listed.Tools, nil
	}
	if answer.result != nil {
		return nil, domain.ErrBotToolsNoTurn.WithDetail("%s", answer.result.Text)
	}
	return nil, domain.ErrBotToolsNoAnswer
}

// Call runs one tool of the home's running turn and answers what it said.
// arguments is the call's input as JSON text.
func (b *ToolBridge) Call(ctx context.Context, home, name, arguments, toolUseID string) (link.BotToolResult, error) {
	// The control plane drops a call past the protocol's limits without an
	// answer, so one is refused here, where the model can read why.
	if size := len(utf16.Encode([]rune(arguments))); size > link.BotToolJSONMaxChars {
		return link.BotToolResult{IsError: true, Text: fmt.Sprintf(
			"The call's arguments are %d characters of JSON, and a call carries at most %d. Send less in one call, or split the work into several.",
			size, link.BotToolJSONMaxChars)}, nil
	}
	if len(name) > botToolNameMax {
		return link.BotToolResult{IsError: true, Text: fmt.Sprintf("No tool is named %q.", name)}, nil
	}
	if len(toolUseID) > botToolUseIDMax {
		toolUseID = ""
	}
	answer, err := b.ask(ctx, home, func(commandID, requestID string) any {
		return link.BotToolCall{
			Type: link.TypeBotToolCall, CommandID: commandID, RequestID: requestID,
			Name: name, Arguments: arguments, ToolUseID: toolUseID,
		}
	})
	if err != nil {
		return link.BotToolResult{}, err
	}
	if answer.result == nil {
		return link.BotToolResult{}, domain.ErrBotToolsNoAnswer
	}
	return *answer.result, nil
}

// ask sends one request on the home's running turn and waits for its
// answer, the turn's end or ctx, whichever comes first.
func (b *ToolBridge) ask(ctx context.Context, home string, message func(commandID, requestID string) any) (toolAnswer, error) {
	requestID, err := newRequestID()
	if err != nil {
		return toolAnswer{}, err
	}
	answer := make(chan toolAnswer, 1)
	b.mu.Lock()
	turn, running := b.turns[home]
	if running {
		b.waiting[requestID] = toolWait{commandID: turn.commandID, answer: answer}
	}
	b.mu.Unlock()
	if !running {
		return toolAnswer{}, domain.ErrBotToolsNoTurn
	}
	forget := func() {
		b.mu.Lock()
		delete(b.waiting, requestID)
		b.mu.Unlock()
	}
	if err := turn.port.Send(message(turn.commandID, requestID)); err != nil {
		forget()
		return toolAnswer{}, domain.ErrBotToolsNoAnswer.WithDetail("the link to Oppenheimer is down: %v", err).WithCause(err)
	}
	select {
	case got, ok := <-answer:
		if !ok {
			return toolAnswer{}, domain.ErrBotToolsNoTurn.WithDetail("the turn ended before Oppenheimer answered")
		}
		return got, nil
	case <-ctx.Done():
		forget()
		return toolAnswer{}, domain.ErrBotToolsNoAnswer.WithCause(ctx.Err())
	}
}

// newRequestID is a random UUID, as the protocol's request ids are.
func newRequestID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}
