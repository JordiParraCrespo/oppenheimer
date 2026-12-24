package codex_test

import (
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Codex reports the conversation's totals so far on each token count: a
// message's tokens are what they grew by, its cached input kept apart from
// the rest, under the turn's model; a call's failure comes from its output;
// the plan's windows from the same event, by their length. Regression: the
// whole conversation counted again on every token count.
func TestTheMeterReadsCodexTotalsAsWhatEachMessageAdded(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	tokens := func(input, cached, output int) string {
		return rolloutLine("event_msg", map[string]any{"type": "token_count",
			"info": map[string]any{"total_token_usage": map[string]any{"input_tokens": input, "cached_input_tokens": cached, "output_tokens": output}},
			"rate_limits": map[string]any{
				"primary":   map[string]any{"used_percent": 23.0, "window_minutes": 300, "resets_at": 1793040000},
				"secondary": map[string]any{"used_percent": 41.0, "window_minutes": 10080},
			}})
	}
	writeRollout(t, sessions, "mine", time.Now(),
		rolloutLine("session_meta", map[string]any{"id": "019a", "cwd": worktree, "originator": "codex_cli_rs"}),
		rolloutLine("turn_context", map[string]any{"cwd": worktree, "model": "gpt-6.1-sol"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "exec_command", "call_id": "call_1", "arguments": `{"cmd":"pnpm test"}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_1", "output": "Process exited with code 1\nOutput:\n1 failed"}),
		tokens(1000, 600, 50),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "exec_command", "call_id": "call_2", "arguments": `{"cmd":"ls"}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_2", "output": "Process exited with code 0\nOutput:\nsrc"}),
		tokens(1800, 1300, 90),
	)
	reader := transcript.New(transcript.Options{CodexSessions: sessions})
	got := reader.Usage(domain.Session{ID: "s1", Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)})
	if len(got.Tokens) != 1 {
		t.Fatalf("tokens = %+v", got.Tokens)
	}
	if b := got.Tokens[0]; b.Model != "gpt-6.1-sol" || b.Messages != 2 || b.InputTokens != 500 || b.CacheReadTokens != 1300 || b.OutputTokens != 90 {
		t.Fatalf("bucket = %+v, want 2 messages, 500 uncached, 1300 cached, 90 out", b)
	}
	if len(got.Tools) != 1 || got.Tools[0].Calls != 2 || got.Tools[0].Errors == nil || *got.Tools[0].Errors != 1 {
		t.Fatalf("tools = %+v", got.Tools)
	}
	if len(got.Limits) != 2 || got.Limits[1].Window != domain.UsageWindowSevenDay || got.Limits[1].UsedPercent != 41 {
		t.Fatalf("limits = %+v", got.Limits)
	}
}
