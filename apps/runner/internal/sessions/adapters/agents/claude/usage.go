package claude

import (
	"bytes"
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// syntheticModel is what Claude Code names a message it wrote itself
// (an interruption, an API error), which no model answered.
const syntheticModel = "<synthetic>"

// meter reads Claude Code's lines. A message is written as one line
// per content block, each repeating its usage as it stood then, so a
// message is counted once, by its id, at the largest figures any of its
// lines gave.
type meter struct {
	messages map[string]*countedMessage
	// calls is each tool call's bucket, by its id, for the result that
	// says whether it failed.
	calls map[string]chat.ToolKey
}

// NewMeter implements chat.UsageSource.
func (Conversations) NewMeter() chat.LineMeter {
	return &meter{messages: map[string]*countedMessage{}, calls: map[string]chat.ToolKey{}}
}

type countedMessage struct {
	key   chat.TokenKey
	usage chat.Usage
}

type meterLine struct {
	Type      string `json:"type"`
	Timestamp string `json:"timestamp"`
	Message   *struct {
		ID      string          `json:"id"`
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   *chat.Usage     `json:"usage"`
	} `json:"message"`
}

func (c *meter) Line(line []byte, into chat.Tally, source string) {
	// Most lines are messages; a summary or a snapshot is not worth decoding.
	if !bytes.Contains(line, []byte(`"message"`)) {
		return
	}
	var l meterLine
	if json.Unmarshal(line, &l) != nil || l.Message == nil {
		return
	}
	hour := chat.HourOf(l.Timestamp)
	switch l.Type {
	case "assistant":
		c.assistant(l, hour, into, source)
	case "user":
		c.results(l.Message.Content, into)
	}
}

func (c *meter) assistant(l meterLine, hour int64, into chat.Tally, source string) {
	msg := l.Message
	if msg.Usage != nil && msg.Model != "" && msg.Model != syntheticModel {
		id := msg.ID
		if id == "" {
			id = l.Timestamp
		}
		seen := c.messages[id]
		if seen == nil {
			seen = &countedMessage{key: chat.TokenKey{Source: source, Hour: hour, Model: msg.Model}}
			c.messages[id] = seen
			into.AddTokens(seen.key, 1, 0, 0, 0, 0)
		}
		next := chat.Usage{
			InputTokens:              max(seen.usage.InputTokens, msg.Usage.InputTokens),
			OutputTokens:             max(seen.usage.OutputTokens, msg.Usage.OutputTokens),
			CacheReadInputTokens:     max(seen.usage.CacheReadInputTokens, msg.Usage.CacheReadInputTokens),
			CacheCreationInputTokens: max(seen.usage.CacheCreationInputTokens, msg.Usage.CacheCreationInputTokens),
		}
		into.AddTokens(seen.key, 0,
			next.InputTokens-seen.usage.InputTokens,
			next.OutputTokens-seen.usage.OutputTokens,
			next.CacheReadInputTokens-seen.usage.CacheReadInputTokens,
			next.CacheCreationInputTokens-seen.usage.CacheCreationInputTokens)
		seen.usage = next
	}
	var blocks []contentBlock
	if json.Unmarshal(msg.Content, &blocks) != nil {
		return
	}
	for _, block := range blocks {
		if block.Type != "tool_use" || block.Name == "" || block.ID == "" {
			continue
		}
		if _, counted := c.calls[block.ID]; counted {
			continue
		}
		key := chat.ToolKey{Source: source, Hour: hour, Tool: block.Name}
		c.calls[block.ID] = key
		into.Call(key, true)
	}
}

// results marks the calls whose result says they failed.
func (c *meter) results(content json.RawMessage, into chat.Tally) {
	if len(content) == 0 || content[0] != '[' {
		return
	}
	var blocks []contentBlock
	if json.Unmarshal(content, &blocks) != nil {
		return
	}
	for _, block := range blocks {
		if block.Type != "tool_result" {
			continue
		}
		key, ok := c.calls[block.ToolUseID]
		if !ok {
			continue
		}
		// A call has one result; a second line naming it counts nothing.
		delete(c.calls, block.ToolUseID)
		if block.IsError {
			into.Failed(key)
		}
	}
}
