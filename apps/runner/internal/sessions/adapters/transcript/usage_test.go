package transcript_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// claudeLine is one Claude Code transcript line, abridged to what the
// meter reads.
func claudeLine(kind, at string, message map[string]any) string {
	line, _ := json.Marshal(map[string]any{"type": kind, "timestamp": at, "message": message})
	return string(line)
}

func usage(input, output, cacheRead, cacheWrite int) map[string]any {
	return map[string]any{
		"input_tokens": input, "output_tokens": output,
		"cache_read_input_tokens": cacheRead, "cache_creation_input_tokens": cacheWrite,
	}
}

// addLines appends lines to path, making the file when there is none.
func addLines(t *testing.T, path string, lines ...string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600) //nolint:gosec // the test's own file
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	if _, err := f.WriteString(strings.Join(lines, "\n") + "\n"); err != nil {
		t.Fatal(err)
	}
}

// A message Claude Code writes as several lines (one per content block,
// each repeating the usage as it stood) is one message at its largest
// figures; a tool call is counted once and failed once its result says so;
// a message Claude Code wrote itself (`<synthetic>`) is no model's. A second
// read, after more lines, counts only what is new. Regression: a session's
// tokens counted once per content block, or every tool call counted as
// often as the file is read.
func TestTheMeterCountsEachClaudeMessageOnceAndEachFailedCall(t *testing.T) {
	projects := t.TempDir()
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, conversation+".jsonl")
	addLines(t, path,
		claudeLine("user", "2026-12-04T10:05:00Z", map[string]any{"role": "user", "content": "Fix the test"}),
		claudeLine("assistant", "2026-12-04T10:05:02Z", map[string]any{
			"id": "msg_1", "model": "claude-opus-5-5", "usage": usage(10, 3, 1000, 200),
			"content": []any{map[string]any{"type": "text", "text": "Looking."}},
		}),
		claudeLine("assistant", "2026-12-04T10:05:03Z", map[string]any{
			"id": "msg_1", "model": "claude-opus-5-5", "usage": usage(10, 80, 1000, 200),
			"content": []any{map[string]any{"type": "tool_use", "id": "toolu_1", "name": "Bash", "input": map[string]any{"command": "pnpm test"}}},
		}),
		claudeLine("user", "2026-12-04T10:05:09Z", map[string]any{"role": "user", "content": []any{
			map[string]any{"type": "tool_result", "tool_use_id": "toolu_1", "is_error": true, "content": "1 failed"},
		}}),
		claudeLine("assistant", "2026-12-04T10:06:00Z", map[string]any{
			"id": "msg_x", "model": "<synthetic>", "usage": usage(0, 0, 0, 0),
			"content": []any{map[string]any{"type": "text", "text": "API Error"}},
		}),
	)
	reader := transcript.New(transcript.Options{ClaudeProjects: projects})
	session := domain.Session{ID: "s1", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}}

	first := reader.Usage(session)
	hour := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC).Unix()
	wantTokens := domain.UsageTokens{Source: conversation, Hour: hour, Model: "claude-opus-5-5", Messages: 1, InputTokens: 10, OutputTokens: 80, CacheReadTokens: 1000, CacheWriteTokens: 200}
	if len(first.Tokens) != 1 || first.Tokens[0] != wantTokens {
		t.Fatalf("tokens = %+v, want %+v", first.Tokens, wantTokens)
	}
	if len(first.Tools) != 1 || first.Tools[0].Tool != "Bash" || first.Tools[0].Calls != 1 || first.Tools[0].Errors == nil || *first.Tools[0].Errors != 1 {
		t.Fatalf("tools = %+v", first.Tools)
	}

	addLines(t, path,
		claudeLine("assistant", "2026-12-04T11:00:01Z", map[string]any{
			"id": "msg_2", "model": "claude-haiku-5-5", "usage": usage(5, 7, 0, 0),
			"content": []any{map[string]any{"type": "tool_use", "id": "toolu_2", "name": "mcp__github__get_pr", "input": map[string]any{}}},
		}),
	)
	second := reader.Usage(session)
	if len(second.Tokens) != 2 || second.Tokens[0] != wantTokens || second.Tokens[1].Model != "claude-haiku-5-5" || second.Tokens[1].Hour != hour+3600 {
		t.Fatalf("tokens after more lines = %+v", second.Tokens)
	}
	if len(second.Tools) != 2 || second.Tools[0].Calls != 1 || second.Tools[1].Tool != "mcp__github__get_pr" {
		t.Fatalf("tools after more lines = %+v", second.Tools)
	}
}

// A line longer than the meter reads (pasted images, a huge tool result) is
// skipped alone: the lines after it in the same read still count.
// Regression: the rest of the read lost for good, a restart losing it again.
func TestTheMeterSkipsAnOverlongLineAndReadsOn(t *testing.T) {
	projects := t.TempDir()
	dir := filepath.Join(projects, "-w")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	huge := claudeLine("user", "2026-12-04T10:05:00Z", map[string]any{"role": "user", "content": strings.Repeat("x", 9<<20)})
	addLines(t, filepath.Join(dir, conversation+".jsonl"), huge,
		claudeLine("assistant", "2026-12-04T10:05:02Z", map[string]any{
			"id": "msg_1", "model": "claude-opus-5-5", "usage": usage(10, 3, 0, 0),
			"content": []any{map[string]any{"type": "text", "text": "Done."}},
		}))
	reader := transcript.New(transcript.Options{ClaudeProjects: projects})
	got := reader.Usage(domain.Session{ID: "s1", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}})
	if len(got.Tokens) != 1 || got.Tokens[0].Messages != 1 || got.Tokens[0].OutputTokens != 3 {
		t.Fatalf("tokens = %+v, want the message after the long line", got.Tokens)
	}
}

// The plan's windows come from the status line's file, read when it
// changes, stamped with when it was written. Regression: no limits for a
// session nobody had open in a browser.
func TestTheMeterReadsThePlansWindowsFromTheStatusLine(t *testing.T) {
	projects, statusDir := t.TempDir(), filepath.Join(t.TempDir(), "statusline")
	dir := filepath.Join(projects, "-w")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	addLines(t, filepath.Join(dir, conversation+".jsonl"),
		claudeLine("user", "2026-12-04T10:05:00Z", map[string]any{"role": "user", "content": "hi"}))
	if _, err := transcript.SaveStatus(statusDir, []byte(payload(23)), ""); err != nil {
		t.Fatal(err)
	}
	reader := transcript.New(transcript.Options{ClaudeProjects: projects, StatusDir: statusDir})
	got := reader.Usage(domain.Session{ID: "s1", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}})
	if len(got.Limits) != 2 {
		t.Fatalf("limits = %+v", got.Limits)
	}
	if got.Limits[0].Window != domain.UsageWindowFiveHour || got.Limits[0].UsedPercent != 23 || got.Limits[0].ResetsAt != 1793040000 || got.Limits[0].ObservedAt == 0 {
		t.Fatalf("five-hour window = %+v", got.Limits[0])
	}
	if got.Limits[1].Window != domain.UsageWindowSevenDay || got.Limits[1].UsedPercent != 41.2 {
		t.Fatalf("weekly window = %+v", got.Limits[1])
	}
}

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

// An agent whose transcript the meter does not read reports nothing, rather
// than zeroes the screen would draw as an idle session.
func TestTheMeterMeasuresNothingForAnAgentItCannotRead(t *testing.T) {
	reader := transcript.New(transcript.Options{ClaudeProjects: t.TempDir(), GrokSessions: t.TempDir()})
	if got := reader.Usage(domain.Session{ID: "s1", Agent: domain.AgentGrok, Worktree: t.TempDir()}); !got.Empty() {
		t.Fatalf("usage = %+v", got)
	}
}

// After the agent moves to another conversation (`/clear`, `/resume`), the
// one it left is still read: lines written there after the last pass count.
// Regression: the meter read only the session's current conversation, so
// the old one's tail was lost at the switch.
func TestTheMeterKeepsReadingAConversationTheAgentLeft(t *testing.T) {
	projects := t.TempDir()
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	const next = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
	old := filepath.Join(dir, conversation+".jsonl")
	message := func(id string, output int) string {
		return claudeLine("assistant", "2026-12-04T10:05:02Z", map[string]any{
			"id": id, "model": "claude-opus-5-5", "usage": usage(1, output, 0, 0),
			"content": []any{map[string]any{"type": "text", "text": "ok"}},
		})
	}
	addLines(t, old, message("msg_1", 10))
	reader := transcript.New(transcript.Options{ClaudeProjects: projects})
	session := domain.Session{ID: "s1", Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}}
	if got := reader.Usage(session); len(got.Tokens) != 1 || got.Tokens[0].Messages != 1 {
		t.Fatalf("first read = %+v", got.Tokens)
	}

	addLines(t, old, message("msg_2", 20))
	addLines(t, filepath.Join(dir, next+".jsonl"), message("msg_3", 30))
	session.Launch.Conversation = next
	got := reader.Usage(session)
	bySource := map[string]domain.UsageTokens{}
	for _, tokens := range got.Tokens {
		bySource[tokens.Source] = tokens
	}
	if bySource[conversation].Messages != 2 || bySource[conversation].OutputTokens != 30 {
		t.Fatalf("the conversation left behind = %+v, want its tail counted", bySource[conversation])
	}
	if bySource[next].Messages != 1 {
		t.Fatalf("the new conversation = %+v", bySource[next])
	}
}

// A conversation the agent leaves before any pass read it is still measured:
// the runner reads it once more while the session still names it, though
// the agent already reports the new one. Regression: that read followed the
// reported conversation, so the old file was never read.
func TestTheMeterReadsAConversationLeftBeforeAnyPass(t *testing.T) {
	const session, next = "6d0e4a1b-2c3d-4e5f-8a9b-0c1d2e3f4a5b", "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
	projects, statusDir := t.TempDir(), t.TempDir()
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	message := func(id string) string {
		return claudeLine("assistant", "2026-12-04T10:05:02Z", map[string]any{
			"id": id, "model": "claude-opus-5-5", "usage": usage(1, 10, 0, 0),
			"content": []any{map[string]any{"type": "text", "text": "ok"}},
		})
	}
	addLines(t, filepath.Join(dir, conversation+".jsonl"), message("msg_1"))
	addLines(t, filepath.Join(dir, next+".jsonl"), message("msg_2"))
	if _, err := transcript.SaveStatus(statusDir, []byte(strings.Replace(payload(10), conversation, next, 1)), session); err != nil {
		t.Fatal(err)
	}
	reader := transcript.New(transcript.Options{ClaudeProjects: projects, StatusDir: statusDir})
	held := domain.Session{ID: session, Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}}

	reader.Usage(held)
	moved := held
	moved.Launch.Conversation = next
	got := reader.Usage(moved)
	bySource := map[string]int64{}
	for _, tokens := range got.Tokens {
		bySource[tokens.Source] += tokens.Messages
	}
	if bySource[conversation] != 1 || bySource[next] != 1 {
		t.Fatalf("messages by conversation = %v, want the one left and the new one", bySource)
	}
}
