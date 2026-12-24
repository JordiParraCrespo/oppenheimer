package codex_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/codex"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A script that runs one command shows it while it runs, takes the command's
// own output and failure when it ends, and shows it once. Regressions: a long
// test run with nothing in the chat until it ended, a failed command drawn as
// one that passed because its script completed, a command in a branch drawn
// before it ran, and the same command drawn twice.
func TestACommandAScriptRunsShowsWhileItRuns(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	script := func(call, input string) string {
		return rolloutLine("response_item", map[string]any{"type": "custom_tool_call", "call_id": call, "name": "exec", "input": input})
	}
	ended := func(call, printed string) string {
		return rolloutLine("response_item", map[string]any{"type": "custom_tool_call_output", "call_id": call, "output": []any{
			map[string]any{"type": "input_text", "text": "Script completed\nWall time 1.0 seconds\nOutput:\n"},
			map[string]any{"type": "input_text", "text": printed},
		}})
	}
	ran := func(id, command, status, output string) string {
		return rolloutLine("event_msg", map[string]any{"type": "item_completed", "item": map[string]any{
			"type": "CommandExecution", "id": id, "command": []string{"/bin/bash", "-lc", command}, "status": status, "aggregated_output": output,
		}})
	}
	path := writeRollout(t, sessions, "mine", time.Now(),
		rolloutLine("session_meta", map[string]any{"id": "019a", "cwd": worktree, "source": "cli"}),
		script("call_1", `const r = await tools.exec_command({workdir: "/w", cmd: "pnpm test \"wallet\""}); text(r.output);`))
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)}, sink)

	chattest.Eventually(t, "the running command", func() bool { return len(sink.Entries()) == 1 })
	call := chattest.Block(sink.Entries()[0])
	if input, _ := call["input"].(map[string]any); call["name"] != "Bash" || input["command"] != `pnpm test "wallet"` {
		t.Fatalf("running = %v, want the command", call)
	}

	chattest.Append(t, path, ran("exec-1", `pnpm test "wallet"`, "failed", "1 failed"), ended("call_1", "1 failed"),
		script("call_2", `if (false) { await tools.exec_command({cmd: "rm wallet.js"}); }`+"\n// tools.exec_command({cmd: \"rm wallet.js\"})"),
		ended("call_2", "nothing to do"),
		script("call_3", `for (const f of ["a", "b"]) { await tools.exec_command({cmd: "cat " + f}); }`),
		ran("exec-3", "cat a", "completed", "A"), ran("exec-4", "cat b", "completed", "B"), ended("call_3", ""),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "done"}))
	chattest.Eventually(t, "the rest", func() bool {
		got := sink.Entries()
		return chattest.Block(got[len(got)-1])["text"] == "done"
	})
	var got []any
	for _, entry := range sink.Entries()[1:] {
		block := chattest.Block(entry)
		if input, ok := block["input"].(map[string]any); ok {
			got = append(got, input["command"])
		} else if block["type"] == "tool_result" {
			got = append(got, block["content"], block["is_error"] == true)
		}
	}
	want := []any{"1 failed", true, nil, "nothing to do", false, "cat a", "A", false, "cat b", "B", false}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
}

// A command that outlives its script takes its own end when that comes, and
// the same command run again takes its own, whichever ends first.
// Regressions: a test run longer than Codex waits (ten seconds) that failed,
// drawn as passed, and a second run drawn with the first one's result.
func TestACommandThatOutlivesItsScriptTakesItsOwnEnd(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	began := time.Date(2026, 11, 2, 10, 0, 0, 0, time.UTC)
	at := func(second int, kind string, payload map[string]any) string {
		line, _ := json.Marshal(map[string]any{
			"timestamp": began.Add(time.Duration(second) * time.Second).Format(time.RFC3339Nano), "type": kind, "payload": payload,
		})
		return string(line)
	}
	script := func(second int, call string) string {
		return at(second, "response_item", map[string]any{
			"type": "custom_tool_call", "call_id": call, "name": "exec", "input": `text(await tools.exec_command({cmd: "pnpm test"}));`,
		})
	}
	ended := func(second int, call, printed string) string {
		return at(second, "response_item", map[string]any{"type": "custom_tool_call_output", "call_id": call, "output": []any{
			map[string]any{"type": "input_text", "text": "Script completed\nWall time 10.0 seconds\nOutput:\n"},
			map[string]any{"type": "input_text", "text": printed},
		}})
	}
	ran := func(from, to int, status, output string) string {
		return at(to, "event_msg", map[string]any{
			"type": "item_completed", "started_at_ms": began.Add(time.Duration(from) * time.Second).UnixMilli(),
			"item": map[string]any{
				"type": "CommandExecution", "id": "exec-" + output, "command": []string{"/bin/bash", "-lc", "pnpm test"},
				"status": status, "aggregated_output": output,
			},
		})
	}
	writeRollout(t, sessions, "mine", time.Now(),
		at(0, "session_meta", map[string]any{"id": "019a", "cwd": worktree, "source": "cli"}),
		script(1, "call_1"), ended(11, "call_1", "first, so far"),
		script(20, "call_2"),
		ran(1, 25, "failed", "first failed"),
		ended(30, "call_2", "second, so far"),
		// Its end is never written: Codex was killed.
		script(40, "call_3"), ended(50, "call_3", "third, so far"),
		script(60, "call_4"), ran(60, 65, "failed", "fourth failed"), ended(65, "call_4", "fourth failed"),
		ran(20, 70, "completed", "second passed"),
		at(80, "event_msg", map[string]any{"type": "user_message", "message": "done"}))
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)}, sink)
	chattest.Eventually(t, "the conversation", func() bool {
		got := sink.Entries()
		return len(got) > 0 && chattest.Block(got[len(got)-1])["text"] == "done"
	})

	var got []string
	ids := map[any]bool{}
	for _, entry := range sink.Entries() {
		if ids[entry["uuid"]] {
			t.Fatalf("two entries are %v", entry["uuid"])
		}
		ids[entry["uuid"]] = true
		switch block := chattest.Block(entry); block["type"] {
		case "tool_use":
			got = append(got, fmt.Sprint(block["id"], " runs"))
		case "tool_result":
			got = append(got, fmt.Sprint(block["tool_use_id"], " ", block["content"], " ", block["is_error"] == true))
		}
	}
	want := []string{
		"call_1 runs", "call_1 first, so far false", "call_2 runs", "call_1 first failed true", "call_2 second, so far false",
		"call_3 runs", "call_3 third, so far false", "call_4 runs", "call_4 fourth failed true", "call_2 second passed false",
	}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// A command from an earlier script that ends while a later one runs is not
// the later one's. Regression: the later script, which only printed, dropped
// with its output.
func TestAnEarlierScriptsCommandLeavesTheRunningOneItsOutput(t *testing.T) {
	reader := codex.New("").Transcriber()
	feed := func(at, kind, payload string) string {
		var out []string
		for _, entry := range reader.Line([]byte(`{"timestamp":"2026-11-02T10:00:`+at+`Z","type":"`+kind+`","payload":`+payload+`}`), 0) {
			out = append(out, string(entry))
		}
		return strings.Join(out, "\n")
	}
	feed("00", "response_item", `{"type":"custom_tool_call","call_id":"a","name":"exec","input":"for (const c of cs) { tools.exec_command({cmd: c}); }"}`)
	feed("01", "response_item", `{"type":"custom_tool_call_output","call_id":"a","output":"started"}`)
	feed("05", "response_item", `{"type":"custom_tool_call","call_id":"b","name":"exec","input":"text(1 + 1);"}`)
	began := time.Date(2026, 11, 2, 10, 0, 0, 500e6, time.UTC).UnixMilli()
	feed("06", "event_msg", fmt.Sprintf(`{"type":"item_completed","started_at_ms":%d,"item":{"type":"CommandExecution","id":"exec-1","command":["bash","-lc","ls"],"status":"completed"}}`, began))
	if got := feed("07", "response_item", `{"type":"custom_tool_call_output","call_id":"b","output":"two"}`); !strings.Contains(got, `"content":"two"`) {
		t.Fatalf("the running script = %s, want its output", got)
	}
}
