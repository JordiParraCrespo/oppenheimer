package antigravity

import (
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

var _ chat.UsageSource = Conversations{}

// NewMeter implements chat.UsageSource.
func (Conversations) NewMeter() chat.LineMeter {
	return &meter{}
}

// meter reads an Antigravity transcript (`transcript_full.jsonl`) into
// running token and tool-call totals. Tool results follow their
// `PLANNER_RESPONSE` calls in FIFO order, matching `entries.go`.
type meter struct {
	pending []chat.ToolKey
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
		if step.Model != "" && (step.InputTokens > 0 || step.CacheReadTokens > 0 || step.OutputTokens > 0) {
			into.AddTokens(
				chat.TokenKey{Source: source, Hour: hour, Model: step.Model},
				1, step.InputTokens, step.OutputTokens, step.CacheReadTokens, 0,
			)
		}
		for _, tc := range step.ToolCalls {
			name, _ := toolUse(tc.Name, tc.Args)
			key := chat.ToolKey{Source: source, Hour: hour, Tool: name}
			into.Call(key, true)
			m.pending = append(m.pending, key)
		}
	case step.Source == "MODEL":
		if len(m.pending) == 0 {
			return
		}
		key := m.pending[0]
		m.pending = m.pending[1:]
		if step.Status == "ERROR" || step.Status == "CANCELED" || step.Error != "" || step.ExitCode != 0 {
			into.Failed(key)
		}
	}
}
