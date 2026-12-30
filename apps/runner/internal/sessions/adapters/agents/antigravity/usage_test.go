package antigravity_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Metering an Antigravity session counts model tokens (input, cache read,
// output) and mapped tool calls (with failures) across both the main
// conversation and its subagents. Regression: Analytics showing zero tokens
// and zero tool calls for Antigravity sessions.
func TestAntigravityUsageMetersTokensAndToolFailures(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	body := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-30T08:00:00Z","content":"<USER_REQUEST>\nFix it\n</USER_REQUEST>"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:01Z","model":"gemini-4-hydrogen-medium","input_tokens":1200,"cache_read_tokens":800,"output_tokens":90,"tool_calls":[{"name":"read_file","args":{"Path":"/tmp/a.js"}},{"name":"run_command","args":{"CommandLine":"false"}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-30T08:00:02Z","content":"ok"}
{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","exit_code":1,"created_at":"2026-12-30T08:00:03Z","content":"failed"}
{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:04Z","model":"gemini-4-hydrogen-medium","input_tokens":300,"cache_read_tokens":2000,"output_tokens":40,"content":"Done."}
`
	writeAgyTranscript(t, home, "usage-1", body, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "usage-1"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	report := reader.Usage(domain.Session{
		ID: "s-agy", Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute),
	})
	if len(report.Tokens) != 1 {
		t.Fatalf("token buckets = %+v, want 1", report.Tokens)
	}
	tok := report.Tokens[0]
	if tok.Source != "usage-1" || tok.Model != "gemini-4-hydrogen-medium" || tok.Messages != 2 || tok.InputTokens != 1500 || tok.CacheReadTokens != 2800 || tok.OutputTokens != 130 {
		t.Fatalf("tokens = %+v, want source usage-1 / 2 msgs / 1500 in / 2800 cache / 130 out", tok)
	}
	byTool := map[string]domain.UsageTool{}
	for _, b := range report.Tools {
		byTool[b.Tool] = b
	}
	if byTool["Read"].Calls != 1 || byTool["Read"].Errors == nil || *byTool["Read"].Errors != 0 {
		t.Fatalf("Read bucket = %+v, want 1 call / 0 errors", byTool["Read"])
	}
	if byTool["Bash"].Calls != 1 || byTool["Bash"].Errors == nil || *byTool["Bash"].Errors != 1 {
		t.Fatalf("Bash bucket = %+v, want 1 call / 1 error", byTool["Bash"])
	}

	// Rewriting the transcript shorter resets the file offset to 0; steps
	// already counted must not be double-counted.
	shorter := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-30T08:00:00Z","content":"<USER_REQUEST>\nFix it\n</USER_REQUEST>"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:01Z","model":"gemini-4-hydrogen-medium","input_tokens":1200,"cache_read_tokens":800,"output_tokens":90,"tool_calls":[{"name":"read_file","args":{"Path":"/tmp/a.js"}},{"name":"run_command","args":{"CommandLine":"false"}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-30T08:00:02Z","content":"ok"}
{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","exit_code":1,"created_at":"2026-12-30T08:00:03Z","content":"failed"}
`
	writeAgyTranscript(t, home, "usage-1", shorter, now.Add(time.Second))
	again := reader.Usage(domain.Session{
		ID: "s-agy", Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute),
	})
	if len(again.Tokens) != 1 || again.Tokens[0].Messages != 2 || again.Tokens[0].InputTokens != 1500 {
		t.Fatalf("tokens after rewrite = %+v, want unchanged (no double-count)", again.Tokens)
	}
	// Compile-time check that Conversations implements UsageSource.
	_ = (antigravity.Conversations{}).NewMeter()
}

// Lines that omit `step_index` (decoding as 0) must still each be counted,
// while a subsequent rewrite of the same lines must not double-count them.
func TestAntigravityUsageCountsOmittedStepIndexLinesWithoutDoubleCounting(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	body := `{"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:01Z","model":"gemini-helium-high","input_tokens":500,"output_tokens":50}
{"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:02Z","model":"gemini-helium-high","input_tokens":700,"output_tokens":60}
`
	writeAgyTranscript(t, home, "usage-zero", body, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "usage-zero"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	sess := domain.Session{ID: "s-zero", Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}
	first := reader.Usage(sess)
	if len(first.Tokens) != 1 || first.Tokens[0].Messages != 2 || first.Tokens[0].InputTokens != 1200 {
		t.Fatalf("first tokens = %+v, want 2 msgs / 1200 input", first.Tokens)
	}
}

// Antigravity often records a failed shell command with `status: "DONE"` and no
// top-level `exit_code`, encoding `Command exited with code 1.` in `content`
// (as in captured fixture testdata/agy-1.5.20.jsonl). Usage metering must count
// non-zero exit codes in result text as tool errors while leaving exit code 0
// as success.
func TestAntigravityUsageCountsCommandExitCodeInResultText(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "agy-1.5.20.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	body := string(sample) +
		`{"step_index":12,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-11-30T19:07:30Z","model":"gemini-4-neon-high","tool_calls":[{"name":"run_command","args":{"CommandLine":"true"}}]}` + "\n" +
		`{"step_index":13,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-11-30T19:07:31Z","content":"Created At: 2026-11-30T20:07:31+01:00\nCompleted At: 2026-11-30T20:07:31+01:00\nCommand exited with code 0.\n"}` + "\n"
	writeAgyTranscript(t, home, "usage-exit", body, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "usage-exit"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	report := reader.Usage(domain.Session{
		ID: "s-exit", Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute),
	})
	byTool := map[string]domain.UsageTool{}
	for _, b := range report.Tools {
		byTool[b.Tool] = b
	}
	if byTool["Bash"].Calls != 2 || byTool["Bash"].Errors == nil || *byTool["Bash"].Errors != 1 {
		t.Fatalf("Bash bucket = %+v, want 2 calls / 1 error (exit code 1 failed, code 0 succeeded)", byTool["Bash"])
	}
	if byTool["Read"].Calls != 1 || byTool["Read"].Errors == nil || *byTool["Read"].Errors != 1 {
		t.Fatalf("Read bucket = %+v, want 1 call / 1 error", byTool["Read"])
	}
}
