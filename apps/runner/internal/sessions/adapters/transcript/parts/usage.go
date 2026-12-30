package parts

import (
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// Counter counts messages made of parts into a session's running totals. A
// message is given again as it changes, and is counted once, by its id, at the
// largest figures it had; so is each of its calls.
type Counter struct {
	messages map[string]*chat.MessageCount
	calls    map[string]*countedCall
}

type countedCall struct {
	key   chat.ToolKey
	ended bool
}

// NewCounter has counted nothing.
func NewCounter() *Counter {
	return &Counter{messages: map[string]*chat.MessageCount{}, calls: map[string]*countedCall{}}
}

// Count adds what message holds beyond what was counted of it, under source,
// and reports whether it is settled: nothing of it will change.
func (c *Counter) Count(message Message, into chat.Tally, source string) (settled bool) {
	info := message.Info
	if info.Role != "assistant" {
		return true
	}
	c.tokens(info, into, source)
	settled = info.Time.Completed > 0
	// A command the person ran themselves (`!ls`) is kept as a reply too,
	// one no model took a step in.
	if !hasStep(message.Parts) {
		return settled
	}
	for _, part := range message.Parts {
		if part.Type == "tool" && part.State != nil {
			settled = c.call(info, part, into, source) && settled
		}
	}
	return settled
}

// tokens counts a reply's tokens; one with none yet, or that failed before
// the model answered, is no message of a model's.
func (c *Counter) tokens(info Info, into chat.Tally, source string) {
	if info.Tokens == nil || info.ModelID == "" {
		return
	}
	usage := chat.Usage{
		InputTokens:              info.Tokens.Input,
		OutputTokens:             info.Tokens.Output + info.Tokens.Reasoning,
		CacheReadInputTokens:     info.Tokens.Cache.Read,
		CacheCreationInputTokens: info.Tokens.Cache.Write,
	}
	if usage == (chat.Usage{}) {
		return
	}
	seen := c.messages[info.ID]
	if seen == nil {
		seen = chat.CountMessage(chat.TokenKey{Source: source, Hour: hourOf(info.Time.Created), Model: info.ModelID}, into)
		c.messages[info.ID] = seen
	}
	seen.Raise(usage, into)
}

// call counts a tool call under the name the chat knows the tool by, and
// reports whether it has ended.
func (c *Counter) call(info Info, part Part, into chat.Tally, source string) (ended bool) {
	seen := c.calls[part.ID]
	if seen == nil {
		name := toolUses(part.Tool, nil)[0].name
		seen = &countedCall{key: chat.ToolKey{Source: source, Hour: hourOf(info.Time.Created), Tool: name}}
		c.calls[part.ID] = seen
		into.Call(seen.key, true)
	}
	if !seen.ended && hasEnded(part) {
		seen.ended = true
		if failed(part) {
			into.Failed(seen.key)
		}
	}
	return seen.ended
}

func hasStep(parts []Part) bool {
	for _, part := range parts {
		if part.Type == "step-start" {
			return true
		}
	}
	return false
}

// hourOf is the hour of a time a store keeps in Unix milliseconds.
func hourOf(ms int64) int64 { return chat.HourAt(time.UnixMilli(ms)) }
