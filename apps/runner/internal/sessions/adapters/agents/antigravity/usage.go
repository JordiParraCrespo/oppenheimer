package antigravity

import (
	"encoding/json"
	"strconv"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

var (
	_ chat.UsageSource    = Conversations{}
	_ chat.UsageSourceKey = Conversations{}
)

// NewMeter implements chat.UsageSource.
func (Conversations) NewMeter() chat.LineMeter {
	return &meter{
		seenPlanner: map[string]bool{},
		seenResult:  map[string]bool{},
	}
}

// SourceKey implements chat.UsageSourceKey: every Antigravity conversation
// and subagent writes to `transcript_full.jsonl`, so key usage buckets by the
// conversation ID rather than the shared basename.
func (Conversations) SourceKey(path string) string {
	return conversationIDOf(path)
}

// meter reads an Antigravity transcript (`transcript_full.jsonl`) into
// running token and tool-call totals. Steps are deduplicated by `step_index`
// (or a content fingerprint when `step_index` is omitted/zero) so a transcript
// file that shrinks and is re-read from offset 0 never double-counts messages,
// tokens, tool calls, or failures.
type meter struct {
	pending     []chat.ToolKey
	seenPlanner map[string]bool
	seenResult  map[string]bool
}

func (m *meter) Line(line []byte, into chat.Tally, source string) {
	var step record
	if json.Unmarshal(line, &step) != nil || step.Source == "" || step.Type == "" {
		return
	}
	hour := chat.HourOf(step.CreatedAt)
	switch {
	case step.Source == "USER_EXPLICIT" && step.Type == "USER_INPUT":
		m.pending = nil
	case step.Source == "MODEL" && step.Type == "PLANNER_RESPONSE":
		m.pending = nil
		id := plannerKey(step)
		fresh := !m.seenPlanner[id]
		m.seenPlanner[id] = true
		if fresh && step.Model != "" && (step.InputTokens > 0 || step.CacheReadTokens > 0 || step.OutputTokens > 0) {
			into.AddTokens(
				chat.TokenKey{Source: source, Hour: hour, Model: step.Model},
				1, step.InputTokens, step.OutputTokens, step.CacheReadTokens, 0,
			)
		}
		for _, tc := range step.ToolCalls {
			name, _ := toolUse(tc.Name, tc.Args)
			key := chat.ToolKey{Source: source, Hour: hour, Tool: name}
			if fresh {
				into.Call(key, true)
			}
			m.pending = append(m.pending, key)
		}
	case step.Source == "MODEL":
		if len(m.pending) == 0 {
			return
		}
		key := m.pending[0]
		m.pending = m.pending[1:]
		id := resultKey(step)
		if m.seenResult[id] {
			return
		}
		m.seenResult[id] = true
		if step.Status == "ERROR" || step.Status == "CANCELED" || step.Error != "" || step.ExitCode != 0 {
			into.Failed(key)
		}
	}
}

func plannerKey(step record) string {
	if step.StepIndex > 0 {
		return "s:" + strconv.Itoa(step.StepIndex)
	}
	return "z:" + step.CreatedAt + "|" + step.Model + "|" +
		strconv.FormatInt(step.InputTokens, 10) + "|" +
		strconv.FormatInt(step.CacheReadTokens, 10) + "|" +
		strconv.FormatInt(step.OutputTokens, 10) + "|" +
		strconv.Itoa(len(step.ToolCalls))
}

func resultKey(step record) string {
	if step.StepIndex > 0 {
		return "s:" + strconv.Itoa(step.StepIndex)
	}
	head := step.Content
	if len(head) > 64 {
		head = head[:64]
	}
	return "z:" + step.CreatedAt + "|" + step.Status + "|" + strconv.Itoa(step.ExitCode) + "|" + head
}
