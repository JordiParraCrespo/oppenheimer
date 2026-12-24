package codex_test

import (
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A script that runs one command shows it while it runs, takes the command's
// own output and failure when it ends, and shows it once when it outlives its
// script. Regressions: a long test run with nothing in the chat until it
// ended, a failed command drawn as one that passed because its script
// completed, and the same command drawn twice.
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
		script("call_2", `text(await tools.exec_command({cmd: "pnpm dev"}));`), ended("call_2", "still running"),
		ran("exec-2", "pnpm dev", "completed", "bye"),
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
	want := []any{"1 failed", true, "pnpm dev", "still running", false, "cat a", "A", false, "cat b", "B", false}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
}
