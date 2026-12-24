package transcript

import (
	"encoding/json"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

var _ chat.UsageSource = codexSource{}

// NewMeter implements chat.UsageSource.
func (codexSource) NewMeter() chat.LineMeter {
	return &codexMeter{calls: map[string]chat.ToolKey{}}
}

// codexMeter reads a Codex rollout. Codex reports the conversation's tokens
// so far on each `token_count`, so a message's tokens are what that total
// grew by; the model is the turn's (`turn_context`).
type codexMeter struct {
	model string
	total codexTotals
	calls map[string]chat.ToolKey
}

type codexTotals struct {
	InputTokens       int64 `json:"input_tokens"`
	CachedInputTokens int64 `json:"cached_input_tokens"`
	OutputTokens      int64 `json:"output_tokens"`
}

type codexMeterPayload struct {
	Type   string          `json:"type"`
	Model  string          `json:"model"`
	Name   string          `json:"name"`
	CallID string          `json:"call_id"`
	ID     string          `json:"id"`
	Output json.RawMessage `json:"output"`
	Info   *struct {
		TotalTokenUsage *codexTotals `json:"total_token_usage"`
	} `json:"info"`
	RateLimits *struct {
		Primary   *codexWindow `json:"primary"`
		Secondary *codexWindow `json:"secondary"`
	} `json:"rate_limits"`
}

func (c *codexMeter) Line(line []byte, into chat.Tally, source string) {
	var l codexLine
	if json.Unmarshal(line, &l) != nil {
		return
	}
	var p codexMeterPayload
	if json.Unmarshal(l.Payload, &p) != nil {
		return
	}
	hour := hourOf(l.Timestamp)
	switch {
	case l.Type == "turn_context" && p.Model != "":
		c.model = p.Model
	case l.Type == "event_msg" && p.Type == "token_count":
		c.tokens(p, hour, into, source)
		c.limits(p, l.Timestamp, into)
	case l.Type == "response_item":
		c.item(p, hour, into, source)
	}
}

func (c *codexMeter) tokens(p codexMeterPayload, hour int64, into chat.Tally, source string) {
	if p.Info == nil || p.Info.TotalTokenUsage == nil {
		return
	}
	now := *p.Info.TotalTokenUsage
	if now.InputTokens < c.total.InputTokens || now.OutputTokens < c.total.OutputTokens || now.CachedInputTokens < c.total.CachedInputTokens {
		// The total started over (a new conversation in the same file):
		// what it says now is all new.
		c.total = codexTotals{}
	}
	// Codex's input counts the cached part too; the report keeps them apart.
	uncached := max(now.InputTokens-now.CachedInputTokens, 0) - max(c.total.InputTokens-c.total.CachedInputTokens, 0)
	cached := now.CachedInputTokens - c.total.CachedInputTokens
	output := now.OutputTokens - c.total.OutputTokens
	c.total = now
	if uncached <= 0 && output == 0 && cached == 0 {
		return
	}
	model := c.model
	if model == "" {
		model = "unknown"
	}
	into.AddTokens(chat.TokenKey{Source: source, Hour: hour, Model: model}, 1, max(uncached, 0), output, cached, 0)
}

func (c *codexMeter) limits(p codexMeterPayload, at string, into chat.Tally) {
	if p.RateLimits == nil {
		return
	}
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return
	}
	for n, window := range []*codexWindow{p.RateLimits.Primary, p.RateLimits.Secondary} {
		if window == nil {
			continue
		}
		name := domain.UsageWindowFiveHour
		if window.WindowMinutes > 24*60 || (window.WindowMinutes == 0 && n == 1) {
			name = domain.UsageWindowSevenDay
		}
		into.Sample(name, window.UsedPercent, window.ResetsAt, t.Unix())
	}
}

func (c *codexMeter) item(p codexMeterPayload, hour int64, into chat.Tally, source string) {
	switch p.Type {
	case "function_call", "custom_tool_call":
		c.called(p.CallID, p.Name, hour, into, source)
	case "local_shell_call":
		c.called(p.CallID, "local_shell", hour, into, source)
	case "web_search_call":
		c.called(p.ID, "web_search", hour, into, source)
	case "function_call_output", "custom_tool_call_output":
		key, ok := c.calls[p.CallID]
		if !ok {
			return
		}
		delete(c.calls, p.CallID)
		if _, failed := codexOutput(p.Output); failed {
			into.Failed(key)
		}
	}
}

func (c *codexMeter) called(id, name string, hour int64, into chat.Tally, source string) {
	if name == "" {
		return
	}
	key := chat.ToolKey{Source: source, Hour: hour, Tool: name}
	if id != "" {
		if _, counted := c.calls[id]; counted {
			return
		}
		c.calls[id] = key
	}
	into.Call(key, true)
}
