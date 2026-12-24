package codex

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

var (
	_ chat.UsageSource   = Conversations{}
	_ chat.RecountSource = Conversations{}
)

const (
	// counting is this meter's way of counting (chat.RecountSource): 2 leaves
	// out the history a fork copies and counts cache writes apart.
	counting = 2
	// marksForksSince is the first Codex 0.x that ends the history a fork
	// copies with a line naming the fork's own thread, and records each
	// response's usage under its thread (`token_usage_record`).
	marksForksSince = 153
	// copyWindow is how long after a rollout's first line an older
	// Codex may still be writing the copied history, which nothing marks the
	// end of. Codex stamps a copied line with the time it copied it, and
	// writes them all at once; a model's first answer takes longer than this.
	copyWindow = 2 * time.Second
)

// NewMeter implements chat.UsageSource.
func (Conversations) NewMeter() chat.LineMeter {
	return &usageReader{calls: map[string]chat.ToolKey{}}
}

// Counting implements chat.RecountSource.
func (Conversations) Counting() int64 { return counting }

// usageReader reads a Codex rollout. Codex reports the conversation's tokens
// so far on each `token_count`, so a message's tokens are what that total
// grew by; the model is the turn's (`turn_context`).
//
// A fork (`/fork`, or a subagent given its parent's history) starts from the
// tokens of the conversation it was forked from: its total carries on from
// the parent's, and its rollout may open with a copy of the parent's lines.
// Those are the parent's own work, counted in the parent's rollout, so a
// fork's meter counts only what the fork did (inherits), and leaves the
// buckets of the copied lines at zero for a control plane that once was
// told otherwise (Counting). Read off Codex's
// `core/src/session/mod.rs` (`record_initial_history`).
type usageReader struct {
	model string
	total tokenTotals
	calls map[string]chat.ToolKey

	// head is the rollout's first `session_meta`, at the time headAt.
	head   *rolloutHead
	headAt time.Time
	// forked is whether the rollout starts from another conversation's.
	forked bool
	// own is whether the copied history is over, answered whether the fork's
	// own first response is recorded, and based whether total holds what the
	// fork started from.
	own, answered, based bool
}

type tokenTotals struct {
	InputTokens           int64 `json:"input_tokens"`
	CachedInputTokens     int64 `json:"cached_input_tokens"`
	CacheWriteInputTokens int64 `json:"cache_write_input_tokens"`
	OutputTokens          int64 `json:"output_tokens"`
}

// uncached is the input neither read from the cache nor written to it:
// Codex's input counts both, and the report keeps them apart.
func (t tokenTotals) uncached() int64 {
	return max(t.InputTokens-t.CachedInputTokens-t.CacheWriteInputTokens, 0)
}

// fellBelow is whether any count is lower than before's: the total started over.
func (t tokenTotals) fellBelow(before tokenTotals) bool {
	return t.InputTokens < before.InputTokens || t.OutputTokens < before.OutputTokens ||
		t.CachedInputTokens < before.CachedInputTokens || t.CacheWriteInputTokens < before.CacheWriteInputTokens
}

// before is the total as it stood before last was added to it.
func (t tokenTotals) before(last tokenTotals) tokenTotals {
	return tokenTotals{
		InputTokens:           max(t.InputTokens-last.InputTokens, 0),
		CachedInputTokens:     max(t.CachedInputTokens-last.CachedInputTokens, 0),
		CacheWriteInputTokens: max(t.CacheWriteInputTokens-last.CacheWriteInputTokens, 0),
		OutputTokens:          max(t.OutputTokens-last.OutputTokens, 0),
	}
}

type meterPayload struct {
	Type     string          `json:"type"`
	Model    string          `json:"model"`
	Name     string          `json:"name"`
	CallID   string          `json:"call_id"`
	ID       string          `json:"id"`
	ThreadID string          `json:"thread_id"`
	Output   json.RawMessage `json:"output"`
	Info     *struct {
		TotalTokenUsage *tokenTotals `json:"total_token_usage"`
		LastTokenUsage  tokenTotals  `json:"last_token_usage"`
	} `json:"info"`
	RateLimits *struct {
		Primary   *planWindow `json:"primary"`
		Secondary *planWindow `json:"secondary"`
	} `json:"rate_limits"`
}

// tool is the tool a `response_item` calls; "" when it calls none.
func (p meterPayload) tool() string {
	switch p.Type {
	case "function_call", "custom_tool_call":
		return p.Name
	case "local_shell_call":
		return "local_shell"
	case "web_search_call":
		return "web_search"
	}
	return ""
}

func (c *usageReader) Line(line []byte, into chat.Tally, source string) {
	var l rolloutLine
	if json.Unmarshal(line, &l) != nil {
		return
	}
	if l.Type == "session_meta" {
		c.meta(l)
		return
	}
	var p meterPayload
	if json.Unmarshal(l.Payload, &p) != nil {
		return
	}
	hour := chat.HourOf(l.Timestamp)
	inherited := c.inherits(l, p)
	switch {
	case l.Type == "turn_context" && p.Model != "":
		c.model = p.Model
	case l.Type == "event_msg" && p.Type == "token_count":
		c.tokens(p, hour, into, source)
		// A copied reading is an old one under a new time.
		if !inherited {
			c.limits(p, l.Timestamp, into)
		}
	case l.Type == "response_item" && inherited:
		if tool := p.tool(); tool != "" {
			into.Uncalled(chat.ToolKey{Source: source, Hour: hour, Tool: tool})
		}
	case l.Type == "response_item":
		c.item(p, hour, into, source)
	}
}

// meta takes the rollout's own `session_meta`, its first; another thread's
// after it is the first line of a copied history.
func (c *usageReader) meta(l rolloutLine) {
	var head rolloutHead
	if json.Unmarshal(l.Payload, &head) != nil {
		return
	}
	if c.head == nil {
		c.head = &head
		c.headAt, _ = time.Parse(time.RFC3339Nano, l.Timestamp)
		c.forked = head.ForkedFromID != ""
	} else if head.ID != c.head.ID {
		c.forked = true
	}
}

// inherits is whether a fork's line is still the history it was forked
// from. The fork's own settings or first response, under its own thread,
// end it; before Codex wrote those, the time does.
func (c *usageReader) inherits(l rolloutLine, p meterPayload) bool {
	if !c.forked || c.own && c.answered {
		return false
	}
	mine := p.ThreadID != "" && p.ThreadID == c.head.ID
	switch {
	case l.Type == "token_usage_record" && mine:
		c.own, c.answered = true, true
	case l.Type == "event_msg" && p.Type == "thread_settings_applied" && mine:
		c.own = true
	}
	if !c.head.marksForks() {
		at, err := time.Parse(time.RFC3339Nano, l.Timestamp)
		if c.own || err != nil || at.Sub(c.headAt) > copyWindow {
			c.own, c.answered = true, true
		}
	}
	return !c.own
}

// marksForks is whether the Codex that wrote the rollout marks where a
// fork's copied history ends.
func (h rolloutHead) marksForks() bool {
	major, rest, _ := strings.Cut(h.CLIVersion, ".")
	minor, _, _ := strings.Cut(rest, ".")
	x, errX := strconv.Atoi(major)
	y, errY := strconv.Atoi(minor)
	return errX == nil && errY == nil && (x > 0 || y >= marksForksSince)
}

func (c *usageReader) tokens(p meterPayload, hour int64, into chat.Tally, source string) {
	if p.Info == nil || p.Info.TotalTokenUsage == nil {
		return
	}
	now := *p.Info.TotalTokenUsage
	key := chat.TokenKey{Source: source, Hour: hour, Model: c.model}
	if key.Model == "" {
		key.Model = "unknown"
	}
	if c.forked && !c.answered {
		// Still the parent's total, copied or repeated: where the fork starts.
		c.total, c.based = now, true
		into.AddTokens(key, 0, 0, 0, 0, 0)
		return
	}
	if c.forked && !c.based {
		// The parent's total was never written here, only carried on from.
		c.total = now.before(p.Info.LastTokenUsage)
	}
	c.based = true
	if now.fellBelow(c.total) {
		// The total started over (a new conversation in the same file):
		// what it says now is all new.
		c.total = tokenTotals{}
	}
	uncached := max(now.uncached()-c.total.uncached(), 0)
	cached := now.CachedInputTokens - c.total.CachedInputTokens
	written := now.CacheWriteInputTokens - c.total.CacheWriteInputTokens
	output := now.OutputTokens - c.total.OutputTokens
	c.total = now
	if uncached == 0 && output == 0 && cached == 0 && written == 0 {
		return
	}
	into.AddTokens(key, 1, uncached, output, cached, written)
}

func (c *usageReader) limits(p meterPayload, at string, into chat.Tally) {
	if p.RateLimits == nil {
		return
	}
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return
	}
	for n, window := range []*planWindow{p.RateLimits.Primary, p.RateLimits.Secondary} {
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

func (c *usageReader) item(p meterPayload, hour int64, into chat.Tally, source string) {
	switch p.Type {
	case "function_call", "custom_tool_call", "local_shell_call":
		c.called(p.CallID, p.tool(), hour, into, source)
	case "web_search_call":
		c.called(p.ID, p.tool(), hour, into, source)
	case "function_call_output", "custom_tool_call_output":
		key, ok := c.calls[p.CallID]
		if !ok {
			return
		}
		delete(c.calls, p.CallID)
		if _, failed := callOutput(p.Output); failed {
			into.Failed(key)
		}
	}
}

func (c *usageReader) called(id, name string, hour int64, into chat.Tally, source string) {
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
