package codex_test

import (
	"encoding/json"
	"fmt"
	"image"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// rolloutLine is one line of a Codex rollout, as the CLI writes it.
func rolloutLine(kind string, payload map[string]any) string {
	line, _ := json.Marshal(map[string]any{"timestamp": "2026-11-02T10:00:00.000Z", "type": kind, "payload": payload})
	return string(line)
}

// writeRollout writes a rollout where Codex keeps today's, modified at.
func writeRollout(t *testing.T, sessions, name string, at time.Time, lines ...string) string {
	t.Helper()
	now := time.Now()
	dir := filepath.Join(sessions, now.Format("2006"), now.Format("01"), now.Format("02"))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "rollout-"+name+".jsonl")
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, at, at); err != nil {
		t.Fatal(err)
	}
	return path
}

// Conversations Codex 0.180 wrote (testdata, answered by a stand-in for the
// model; their paths scrubbed and the instructions it was given cut).
//
// In `conversation`: a question, a command that failed, a patch over two
// files, a command stopped by the person, and a message after it. In
// `code-mode`, from a model that runs its tools from a script: a command that
// failed, two at once, a patch, a script that ran neither, one that threw,
// and a command stopped by the person. Regressions: a version of Codex that
// writes any of these another way, read as an empty or a partial chat; a
// reply with no model; and a script drawn as its JavaScript, in place of the
// commands it ran.
func TestASavedCodexConversationReadsAsItsSavedChat(t *testing.T) {
	for saved, chat := range map[string]string{"conversation.jsonl": "chat.jsonl", "code-mode.jsonl": "code-mode-chat.jsonl"} {
		t.Run(saved, func(t *testing.T) {
			lines, err := os.ReadFile(filepath.Join("testdata", saved))
			if err != nil {
				t.Fatal(err)
			}
			sessions := t.TempDir()
			writeRollout(t, sessions, "saved", time.Now(), strings.TrimSpace(string(lines)))
			sink := &chattest.Recorder{}
			chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
				domain.Session{Agent: domain.AgentCodex, Place: domain.PlaceFolder, Folder: "/home/dev/src/app", Created: time.Now().Add(-time.Minute)}, sink)

			chattest.Eventually(t, "the conversation", sink.HistoryEnded)
			chattest.Saved(t, filepath.Join("testdata", chat), sink.Entries())
		})
	}
}

// A Codex session's rollout reaches the chat as the transcript lines it
// already draws: what the person typed (not the context Codex injects), the
// reasoning summary, a command as Bash with its exit code read as failure, a
// patch as an Edit per file with its lines, the reply under its model, the
// context and the plan's windows as the status, and a stopped turn as the
// interrupted note. Another directory's rollout, and one of this directory's
// from before the session, are never read. Regression: an empty Chat tab on a
// Codex session, a stranger's conversation in it, or Codex's injected context
// shown as the person's prompt.
func TestACodexRolloutReadsAsTheChatsTranscript(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	created := time.Now().Add(-time.Minute)
	meta := func(cwd string) string {
		return rolloutLine("session_meta", map[string]any{"id": "019a", "cwd": cwd, "originator": "codex_cli_rs"})
	}
	writeRollout(t, sessions, "other", time.Now(), meta(t.TempDir()),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "another worktree"}))
	writeRollout(t, sessions, "older", created.Add(-time.Hour), meta(worktree),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "before the session"}))
	path := writeRollout(t, sessions, "mine", time.Now(), meta(worktree),
		rolloutLine("turn_context", map[string]any{"cwd": worktree, "model": "gpt-6.1-sol"}),
		rolloutLine("response_item", map[string]any{"type": "message", "role": "user", "content": []any{
			map[string]any{"type": "input_text", "text": "<environment_context>injected</environment_context>"},
		}}),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "Fix the wallet test"}),
		rolloutLine("response_item", map[string]any{"type": "reasoning", "summary": []any{
			map[string]any{"type": "summary_text", "text": "**Reading the test**"},
		}, "encrypted_content": "x"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "exec_command", "call_id": "call_1",
			"arguments": `{"cmd":"pnpm test wallet","workdir":"/w"}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_1",
			"output": "Chunk ID: 1\nWall time: 2.1 seconds\nProcess exited with code 1\nOutput:\n1 failed"}),
		rolloutLine("response_item", map[string]any{"type": "custom_tool_call", "name": "apply_patch", "call_id": "call_2", "status": "completed",
			"input": "*** Begin Patch\n*** Update File: src/wallet.ts\n@@\n-  return rows.reduce(add);\n+  return rows.reduce(add, 0);\n*** End Patch\n"}),
		rolloutLine("response_item", map[string]any{"type": "custom_tool_call_output", "call_id": "call_2",
			"output": `{"output":"Success. Updated the following files:\nM src/wallet.ts\n","metadata":{"exit_code":0}}`}),
		rolloutLine("response_item", map[string]any{"type": "message", "role": "assistant", "content": []any{
			map[string]any{"type": "output_text", "text": "Fixed: reduce had no initial value."},
		}}),
		rolloutLine("event_msg", map[string]any{"type": "token_count",
			"info": map[string]any{"last_token_usage": map[string]any{"input_tokens": 50000, "output_tokens": 4000, "total_tokens": 54000}, "model_context_window": 270000},
			"rate_limits": map[string]any{
				"primary":   map[string]any{"used_percent": 23.0, "window_minutes": 300, "resets_at": 1793040000},
				"secondary": map[string]any{"used_percent": 41.0, "window_minutes": 10080},
			}}),
	)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: created}, sink)

	chattest.Eventually(t, "the rollout", func() bool { return len(sink.Entries()) == 8 })
	got := sink.Entries()
	if block := chattest.Block(got[0]); got[0]["type"] != "user" || block["text"] != "Fix the wallet test" {
		t.Fatalf("first entry = %v, want the person's prompt alone", got[0])
	}
	if block := chattest.Block(got[1]); block["type"] != "thinking" || block["thinking"] != "**Reading the test**" {
		t.Fatalf("second entry = %v, want the reasoning summary", got[1])
	}
	call := chattest.Block(got[2])
	if input, _ := call["input"].(map[string]any); call["name"] != "Bash" || input["command"] != "pnpm test wallet" || call["id"] != "call_1" {
		t.Fatalf("third entry = %v, want the command as Bash", got[2])
	}
	if result := chattest.Block(got[3]); result["tool_use_id"] != "call_1" || result["is_error"] != true || result["content"] != "1 failed" {
		t.Fatalf("fourth entry = %v, want the command's output, failed", got[3])
	}
	edit := chattest.Block(got[4])
	if input, _ := edit["input"].(map[string]any); edit["name"] != "Edit" || input["file_path"] != "src/wallet.ts" ||
		input["old_string"] != "  return rows.reduce(add);" || input["new_string"] != "  return rows.reduce(add, 0);" {
		t.Fatalf("fifth entry = %v, want the patch as an Edit", got[4])
	}
	if result := chattest.Block(got[5]); result["tool_use_id"] != "call_2" || result["is_error"] == true {
		t.Fatalf("sixth entry = %v, want the patch's result", got[5])
	}
	reply := got[6]
	if message, _ := reply["message"].(map[string]any); chattest.Block(reply)["text"] != "Fixed: reduce had no initial value." || message["model"] != "gpt-6.1-sol" {
		t.Fatalf("seventh entry = %v, want the reply under its model", reply)
	}
	status := got[7]
	context, _ := status["context_window"].(map[string]any)
	limits, _ := status["rate_limits"].(map[string]any)
	fiveHour, _ := limits["five_hour"].(map[string]any)
	sevenDay, _ := limits["seven_day"].(map[string]any)
	if status["type"] != chat.StatusEntryType || context["used_percentage"] != 20.0 || context["context_window_size"] != 270000.0 ||
		fiveHour["used_percentage"] != 23.0 || sevenDay["used_percentage"] != 41.0 {
		t.Fatalf("eighth entry = %v, want the context and the plan's windows as the status", status)
	}

	chattest.Append(t, path, rolloutLine("event_msg", map[string]any{"type": "turn_aborted", "reason": "interrupted"}))
	chattest.Eventually(t, "the stop", func() bool { return len(sink.Entries()) == 9 })
	if stop := chattest.Block(sink.Entries()[8]); stop["text"] != "[Request interrupted by user]" {
		t.Fatalf("last entry = %v, want the interrupted note", stop)
	}
}

// A request the API refuses ends the turn on its `task_complete`, the one line
// that says so (0.180.0). Regression: the chat said the turn was at work for
// ever, and held every message sent after it.
func TestACodexTurnThatFailsEndsOnItsError(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	now := time.Now()
	failed := func(message string) string {
		return rolloutLine("event_msg", map[string]any{"type": "task_complete", "turn_id": "t", "last_agent_message": nil,
			"error": map[string]any{"message": message, "codex_error_info": "other"}})
	}
	writeRollout(t, sessions, "failed", now,
		rolloutLine("session_meta", map[string]any{"id": "0195", "cwd": filepath.Clean(worktree), "source": "cli"}),
		failed(`{"error":{"message":"This model does not take images.","type":"invalid_request_error","code":null}}`),
		failed("You've hit your usage limit."),
		rolloutLine("event_msg", map[string]any{"type": "task_complete", "turn_id": "t", "last_agent_message": "Done."}),
	)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: now.Add(-time.Hour)}, sink)
	chattest.Eventually(t, "both errors", func() bool { return len(sink.Entries()) >= 2 })
	got := sink.Entries()
	first, second := chattest.Block(got[0]), chattest.Block(got[1])
	if len(got) != 2 || got[0]["type"] != "assistant" || first["text"] != "**Error**: This model does not take images." ||
		second["text"] != "**Error**: You've hit your usage limit." {
		t.Fatalf("entries = %v, want each error once, in the API's words, and none for a turn that went well", got)
	}
}

// The summary a compaction writes for the model is no reply (0.180.0).
// Regression: "Context compacted" under a page of notes to another model.
func TestACodexCompactionKeepsItsSummaryToItself(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	now := time.Now()
	writeRollout(t, sessions, "compacted", now,
		rolloutLine("session_meta", map[string]any{"id": "0196", "cwd": filepath.Clean(worktree), "source": "cli"}),
		`{"timestamp":"2026-12-29T00:27:53.917Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"Handoff summary"}]},"metadata":{"client_authored":false,"compaction_output":true}}`,
		rolloutLine("compacted", map[string]any{"message": "Another language model: Handoff summary"}),
	)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: now.Add(-time.Hour)}, sink)
	chattest.Eventually(t, "the history", sink.HistoryEnded)
	if got := sink.Entries(); len(got) != 1 || got[0]["isCompactSummary"] != true {
		t.Fatalf("entries = %v, want the compaction alone", got)
	}
}

// Codex 0.167 stopped writing `user_message` to the rollout: what the person
// typed is the `UserMessage` an `item_completed` finishes, the same words as
// the `response_item` beside it but without the context Codex injects there.
// Each message shows once, a version writing it both ways included, and the
// same words typed again in a later turn show again. Regression: the Chat tab
// of a Codex session opened on its reply, the person's message missing.
func TestACodexMessageReadsFromTheItemCodexCompleted(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	typed := func(text string) []string {
		return []string{
			rolloutLine("event_msg", map[string]any{"type": "task_started", "turn_id": "t"}),
			rolloutLine("response_item", map[string]any{"type": "message", "role": "user", "content": []any{
				map[string]any{"type": "input_text", "text": "<environment_context>injected</environment_context>"},
			}}),
			rolloutLine("response_item", map[string]any{"type": "message", "role": "user", "content": []any{
				map[string]any{"type": "input_text", "text": text},
			}}),
			rolloutLine("event_msg", map[string]any{"type": "item_completed", "turn_id": "t", "item": map[string]any{
				"type": "UserMessage", "id": "u", "content": []any{
					map[string]any{"type": "text", "text": text, "text_elements": []any{}},
					map[string]any{"type": "local_image", "path": "/tmp/shot.png"},
				},
			}}),
		}
	}
	lines := []string{rolloutLine("session_meta", map[string]any{"id": "01a1", "cwd": worktree, "source": "cli"})}
	lines = append(lines, typed("Hello world")...)
	lines = append(lines,
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "Hello world", "images": []any{"x"}}),
		rolloutLine("event_msg", map[string]any{"type": "task_complete", "turn_id": "t"}),
	)
	lines = append(lines, typed("Hello world")...)
	writeRollout(t, sessions, "mine", time.Now(), lines...)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)}, sink)

	chattest.Eventually(t, "both messages", func() bool { return len(sink.Entries()) == 2 })
	time.Sleep(100 * time.Millisecond)
	got := sink.Entries()
	if len(got) != 2 {
		t.Fatalf("entries = %v, want the two turns' messages once each", got)
	}
	for _, entry := range got {
		message, _ := entry["message"].(map[string]any)
		blocks, _ := message["content"].([]any)
		text, _ := blocks[0].(map[string]any)
		image, _ := blocks[len(blocks)-1].(map[string]any)
		if entry["type"] != "user" || len(blocks) != 2 || text["text"] != "Hello world" || image["type"] != "image" {
			t.Fatalf("entry = %v, want the person's words and their image", entry)
		}
	}
}

// The images a person sent to Codex reach the chat as pictures, off the line
// Codex writes for the model just before the message, in either form it
// writes the message. Regressions: "1 file attached" in place of the image;
// a version that writes the message both ways showing it twice; an image
// drawn from a message that carried another.
func TestImagesSentToCodexReachTheChatAsPreviews(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	wide, tall := chattest.Picture(t, 40, 10), chattest.Picture(t, 10, 40)
	forModel := func(images ...map[string]any) string {
		content := []any{}
		for _, img := range images {
			img["type"] = "input_image"
			content = append(content, map[string]any{"type": "input_text", "text": "<image>"}, img)
		}
		return rolloutLine("response_item", map[string]any{"type": "message", "role": "user", "content": content})
	}
	inline := func(data string) map[string]any {
		return map[string]any{"image_url": "data:image/png;base64," + data}
	}
	completed := func(text string, paths ...string) string {
		content := []any{map[string]any{"type": "text", "text": text}}
		for _, path := range paths {
			content = append(content, map[string]any{"type": "local_image", "path": path})
		}
		return rolloutLine("event_msg", map[string]any{"type": "item_completed", "item": map[string]any{"type": "UserMessage", "content": content}})
	}
	message := func(text string, paths ...string) string {
		return rolloutLine("event_msg", map[string]any{"type": "user_message", "message": text, "images": []any{}, "local_images": paths})
	}
	writeRollout(t, sessions, "mine", time.Now(),
		rolloutLine("session_meta", map[string]any{"id": "01a1", "cwd": worktree, "source": "cli"}),
		forModel(inline(wide), inline(tall)), completed("both", "/a.png", "/b.png"), message("both", "/a.png", "/b.png"),
		forModel(inline(tall)), message("older form", "/b.png"),
		forModel(map[string]any{"file_id": "file-1"}), completed("kept elsewhere", "/a.png"),
		forModel(inline(wide)), completed("another count", "/a.png", "/b.png"),
		completed("no line for the model", "/a.png"),
	)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: time.Now().Add(-time.Minute)}, sink)

	want := []struct {
		text     string
		previews []image.Point
	}{
		{"both", []image.Point{{X: 40, Y: 10}, {X: 10, Y: 40}}},
		{"older form", []image.Point{{X: 10, Y: 40}}},
		{"kept elsewhere", []image.Point{{}}},
		{"another count", []image.Point{{}, {}}},
		{"no line for the model", []image.Point{{}}},
	}
	chattest.Eventually(t, "the messages", func() bool { return len(sink.Entries()) >= len(want) })
	got := sink.Entries()
	if len(got) != len(want) {
		t.Fatalf("%d entries, want each message once: %v", len(got), got)
	}
	for i, w := range want {
		if text := chattest.Block(got[i])["text"]; text != w.text {
			t.Fatalf("message %d = %v, want %q", i, text, w.text)
		}
		if previews := chattest.Previews(t, got[i]); !slices.Equal(previews, w.previews) {
			t.Errorf("%q has previews %v, want %v", w.text, previews, w.previews)
		}
	}
}

// Codex 0.167 keeps threads of its own in the session's directory beside the
// person's conversation: an approval's guardian review, a compaction, a
// review, a memory consolidation, a fork attached to the conversation. Each
// is a rollout written after the conversation's last line, and none is a
// conversation the person had, so the chat stays on theirs, as `codex resume`
// does. Regression: the Chat tab of a Codex session moved to one of them, one
// turn with no prompt, and showed nothing the person typed after it.
func TestACodexSessionsChatStaysOnThePersonsConversation(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	created := time.Now().Add(-time.Hour)
	said := func(text string) string {
		return rolloutLine("response_item", map[string]any{"type": "message", "role": "assistant", "content": []any{
			map[string]any{"type": "output_text", "text": text},
		}})
	}
	writeRollout(t, sessions, "mine", time.Now().Add(-time.Minute),
		rolloutLine("session_meta", map[string]any{"id": "thr-main", "cwd": worktree, "source": "vscode", "thread_source": "user"}),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "Port this PR"}),
		said("Opened the PR."),
	)
	for name, meta := range map[string]map[string]any{
		"guardian":      {"source": map[string]any{"internal": "guardian"}, "thread_source": "guardian_review"},
		"memory":        {"source": map[string]any{"internal": "memory_consolidation"}, "thread_source": "memory_consolidation"},
		"compact":       {"source": map[string]any{"subagent": "compact"}},
		"review":        {"source": map[string]any{"subagent": "review"}, "thread_source": "subagent"},
		"attached-fork": {"source": "vscode", "thread_source": "user", "forked_from_id": "thr-main", "attached_thread": true},
		"feature":       {"source": "vscode", "thread_source": "side_question"},
	} {
		meta["id"], meta["cwd"] = "thr-"+name, worktree
		writeRollout(t, sessions, name, time.Now(), rolloutLine("session_meta", meta), said("Not the person's: "+name))
	}
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: created}, sink)

	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) >= 2 })
	time.Sleep(200 * time.Millisecond)
	got := sink.Entries()
	if len(got) != 2 || chattest.Block(got[0])["text"] != "Port this PR" || chattest.Block(got[1])["text"] != "Opened the PR." {
		t.Fatalf("entries = %v, want the person's conversation alone", got)
	}
}

// A chat of Codex's goes tail first. What breaks this: a page cut past the line
// that names its turn's model, or a turn's token count sent with an older page
// and shown as the status now.
func TestACodexChatGoesTailFirst(t *testing.T) {
	saved, err := os.ReadFile(filepath.Join("testdata", "conversation.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	head, turns, _ := strings.Cut(strings.TrimSpace(string(saved)), "\n")
	tailFirst(t, head, strings.TrimSpace(strings.Repeat(turns+"\n", 30)))
}

// One turn too long to find its opening near the end is cut inside. What
// breaks this: what follows the cut has no model, and a patch over two files
// has a result for the first alone.
func TestACodexTurnCutInsideKeepsItsModelAndItsCallsTogether(t *testing.T) {
	saved, err := os.ReadFile(filepath.Join("testdata", "conversation.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	// The saved turn's opening, its model and its prompt.
	lines := strings.Split(strings.TrimSpace(string(saved)), "\n")[:12]
	written := strings.Repeat("x", 20_000)
	for i := range 200 {
		lines = append(lines,
			fmt.Sprintf(`{"timestamp":"2026-12-24T14:40:24.120Z","type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","call_id":"k%d","input":"*** Begin Patch\n*** Add File: a%d\n+%s\n*** Add File: b%d\n+%s\n*** End Patch"}}`, i, i, written, i, written),
			fmt.Sprintf(`{"timestamp":"2026-12-24T14:40:24.120Z","type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"k%d","output":"Done"}}`, i))
	}
	tailFirst(t, lines[0], strings.Join(lines[1:], "\n"))
}

// tailFirst holds a rollout, its first line and the rest, to
// chattest.TailFirst.
func tailFirst(t *testing.T, head, rest string) {
	t.Helper()
	sessions := t.TempDir()
	writeRollout(t, sessions, "long", time.Now(), head, rest)
	chattest.TailFirst(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Place: domain.PlaceFolder, Folder: "/home/dev/src/app", Created: time.Now().Add(-time.Minute)})
}
