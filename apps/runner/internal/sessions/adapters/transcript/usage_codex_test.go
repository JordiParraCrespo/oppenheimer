package transcript_test

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// forkedAt is when the forks below were made, on the hour before their work.
var forkedAt = time.Date(2026, 12, 4, 10, 59, 0, 0, time.UTC)

// lineAt is a rollout line written a while after the fork was made.
func lineAt(after time.Duration, kind string, payload map[string]any) string {
	line, _ := json.Marshal(map[string]any{"timestamp": forkedAt.Add(after).Format(time.RFC3339Nano), "type": kind, "payload": payload})
	return string(line)
}

// codexUsage is a Codex usage: input holds the cached and written parts.
func codexUsage(input, cached, written, output int) map[string]any {
	return map[string]any{"input_tokens": input, "cached_input_tokens": cached, "cache_write_input_tokens": written, "output_tokens": output}
}

func tokenCount(after time.Duration, total, last map[string]any) string {
	return lineAt(after, "event_msg", map[string]any{"type": "token_count",
		"info":        map[string]any{"total_token_usage": total, "last_token_usage": last},
		"rate_limits": map[string]any{"primary": map[string]any{"used_percent": 23.0, "window_minutes": 300}}})
}

func toolCall(after time.Duration, id, name string) string {
	return lineAt(after, "response_item", map[string]any{"type": "function_call", "name": name, "call_id": id, "arguments": "{}"})
}

func meterCodex(t *testing.T, sessions, worktree string) domain.UsageTotals {
	t.Helper()
	reader := transcript.New(transcript.Options{CodexSessions: sessions})
	return reader.Usage(domain.Session{ID: "s1", Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)})
}

// spent is the sum of a report's token buckets, and its calls by tool.
func spent(totals domain.UsageTotals) (domain.UsageTokens, map[string]int64) {
	var sum domain.UsageTokens
	for _, b := range totals.Tokens {
		sum.Messages += b.Messages
		sum.InputTokens += b.InputTokens
		sum.OutputTokens += b.OutputTokens
		sum.CacheReadTokens += b.CacheReadTokens
		sum.CacheWriteTokens += b.CacheWriteTokens
	}
	calls := map[string]int64{}
	for _, tool := range totals.Tools {
		if tool.Calls > 0 {
			calls[tool.Tool] += tool.Calls
		}
	}
	return sum, calls
}

// A fork's rollout opens with its parent's lines, and its total carries on
// from the parent's: only the fork's own response, call and plan reading
// count, whichever way that Codex shows where the copy ends. The bucket the
// copy alone would have filled is reported empty, so one an older runner
// sent is corrected. Regression: a forked conversation counted its parent's
// whole history again.
func TestTheMeterCountsOnlyWhatACodexForkDid(t *testing.T) {
	copied := func(slow time.Duration) []string {
		return []string{
			lineAt(slow, "session_meta", map[string]any{"id": "parent", "cwd": "/elsewhere"}),
			lineAt(slow, "turn_context", map[string]any{"model": "gpt-6.1-sol"}),
			toolCall(slow, "call_1", "exec_command"),
			tokenCount(slow, codexUsage(1000, 300, 400, 100), codexUsage(1000, 300, 400, 100)),
		}
	}
	const work = 2 * time.Minute
	own := []string{
		toolCall(work, "call_2", "apply_patch"),
		tokenCount(work, codexUsage(1600, 700, 450, 120), codexUsage(600, 400, 50, 20)),
	}
	settings := func(thread string, after time.Duration) string {
		return lineAt(after, "event_msg", map[string]any{"type": "thread_settings_applied", "thread_id": thread})
	}
	record := func(thread string, after time.Duration) string {
		return lineAt(after, "token_usage_record", map[string]any{"thread_id": thread, "response_id": "resp"})
	}
	cases := map[string]struct {
		version string
		lines   []string
	}{
		"a copy slower than the window, ended by the fork's own settings": {"0.167.0",
			append(append(copied(5*time.Second), record("parent", 5*time.Second), settings("parent", 5*time.Second), settings("fork", 5*time.Second)),
				own[0], record("fork", work), own[1])},
		"the parent's total repeated before the first answer": {"0.167.0",
			append(append(copied(0), settings("fork", 0), tokenCount(time.Second, codexUsage(1000, 300, 400, 100), codexUsage(1000, 300, 400, 100))),
				own[0], record("fork", work), own[1])},
		"an older Codex, which marks nothing": {"0.144.0", append(copied(0), own...)},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			sessions, worktree := t.TempDir(), t.TempDir()
			head := lineAt(0, "session_meta", map[string]any{"id": "fork", "forked_from_id": "parent", "cwd": worktree, "cli_version": tc.version})
			writeRollout(t, sessions, "fork", time.Now(), append([]string{head}, tc.lines...)...)

			got := meterCodex(t, sessions, worktree)
			sum, calls := spent(got)
			if want := (domain.UsageTokens{Messages: 1, InputTokens: 150, CacheReadTokens: 400, CacheWriteTokens: 50, OutputTokens: 20}); sum != want {
				t.Fatalf("spent = %+v, want %+v", sum, want)
			}
			if len(calls) != 1 || calls["apply_patch"] != 1 {
				t.Fatalf("calls = %v, want the fork's own one", calls)
			}
			copyHour := forkedAt.Truncate(time.Hour).Unix()
			if first := got.Tokens[0]; first.Hour != copyHour || first.Messages != 0 {
				t.Fatalf("the copy's bucket = %+v, want it reported empty", first)
			}
			if got.Counting != 2 {
				t.Fatalf("counting = %d, want 2: a lower count must replace the stored one", got.Counting)
			}
			for _, limit := range got.Limits {
				if limit.ObservedAt < forkedAt.Add(time.Second).Unix() {
					t.Fatalf("limit = %+v, read off a copied line", limit)
				}
			}
		})
	}
}

// A subagent that refers to its parent's history instead of copying it still
// carries the parent's total: its first response is what that response used.
// Regression: the parent's whole total was counted as the subagent's first
// message.
func TestTheMeterCountsASubagentWhoseTotalStartsAtItsParents(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	writeRollout(t, sessions, "parent", time.Now(),
		lineAt(0, "session_meta", map[string]any{"id": "parent", "cwd": worktree, "cli_version": "0.170.0"}),
		lineAt(0, "turn_context", map[string]any{"model": "gpt-6.1-sol"}),
		tokenCount(0, codexUsage(1000, 0, 0, 100), codexUsage(1000, 0, 0, 100)),
	)
	writeRollout(t, sessions, "child", time.Now(),
		lineAt(0, "session_meta", map[string]any{"id": "child", "forked_from_id": "parent", "parent_thread_id": "parent", "cwd": worktree, "cli_version": "0.170.0"}),
		lineAt(0, "event_msg", map[string]any{"type": "thread_settings_applied", "thread_id": "child"}),
		lineAt(0, "turn_context", map[string]any{"model": "gpt-6.1-sol"}),
		lineAt(time.Second, "token_usage_record", map[string]any{"thread_id": "child"}),
		tokenCount(time.Second, codexUsage(1200, 150, 0, 120), codexUsage(200, 150, 0, 20)),
	)
	sum, _ := spent(meterCodex(t, sessions, worktree))
	if want := (domain.UsageTokens{Messages: 2, InputTokens: 1050, CacheReadTokens: 150, OutputTokens: 120}); sum != want {
		t.Fatalf("spent = %+v, want %+v", sum, want)
	}
}

// When a conversation fills its context Codex sets the total back to zero;
// the next response counts whole, and nothing before it is lost or doubled.
// Regression: tokens written to the cache were counted as plain input.
func TestTheMeterCountsOnAfterCodexFillsItsContext(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	writeRollout(t, sessions, "mine", time.Now(),
		lineAt(0, "session_meta", map[string]any{"id": "mine", "cwd": worktree}),
		lineAt(0, "turn_context", map[string]any{"model": "gpt-6.1-sol"}),
		tokenCount(0, codexUsage(1000, 300, 400, 100), codexUsage(1000, 300, 400, 100)),
		tokenCount(0, codexUsage(1000, 300, 400, 100), codexUsage(1000, 300, 400, 100)),
		tokenCount(0, codexUsage(0, 0, 0, 0), codexUsage(0, 0, 0, 0)),
		tokenCount(0, codexUsage(500, 0, 200, 10), codexUsage(500, 0, 200, 10)),
	)
	sum, _ := spent(meterCodex(t, sessions, worktree))
	if want := (domain.UsageTokens{Messages: 2, InputTokens: 600, CacheReadTokens: 300, CacheWriteTokens: 600, OutputTokens: 110}); sum != want {
		t.Fatalf("spent = %+v, want %+v", sum, want)
	}
}

// A rollout longer than one pass reads is reported once it was read to its
// end. Regression: a corrected count replaces the stored one, so the first
// pass's half would have stood for a session that closed before the next.
func TestTheMeterReportsALongCodexRolloutOnlyOnceItIsRead(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	filler := lineAt(0, "response_item", map[string]any{"type": "message", "text": strings.Repeat("x", 6<<20)})
	writeRollout(t, sessions, "long", time.Now(),
		lineAt(0, "session_meta", map[string]any{"id": "long", "cwd": worktree}),
		tokenCount(0, codexUsage(100, 0, 0, 10), codexUsage(100, 0, 0, 10)),
		filler, filler, filler,
		tokenCount(0, codexUsage(300, 0, 0, 30), codexUsage(200, 0, 0, 20)),
	)
	reader := transcript.New(transcript.Options{CodexSessions: sessions})
	session := domain.Session{ID: "s1", Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)}
	if got := reader.Usage(session); len(got.Tokens) != 0 {
		t.Fatalf("half a rollout was reported: %+v", got.Tokens)
	}
	if sum, _ := spent(reader.Usage(session)); sum.Messages != 2 || sum.InputTokens != 300 {
		t.Fatalf("spent = %+v, want both messages", sum)
	}
}
