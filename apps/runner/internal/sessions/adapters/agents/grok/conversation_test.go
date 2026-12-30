package grok_test

import (
	"encoding/json"
	"fmt"
	"image"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/grok"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// conversation is the session's own, a UUID.
const conversation = "9d2f6b18-4c37-4a90-b6e1-3a5c7e8f0b24"

// acpLine is one line of Grok's `updates.jsonl`: an ACP session update, in
// the notification that carries it.
func acpLine(update map[string]any) string {
	line, _ := json.Marshal(map[string]any{"sessionId": conversation, "update": update})
	return string(line)
}

func chunk(kind, text string) string {
	return acpLine(map[string]any{"sessionUpdate": kind, "content": map[string]any{"type": "text", "text": text}})
}

// A Grok session's ACP updates reach the chat as the transcript lines it
// already draws: the prompt and the reply whole however many chunks they came
// in, a command as Bash once it runs and its result once it ends, an edit as
// an Edit with its diff once it is done, the plan as the task list. The
// session's folder is found by the session's own id, whichever directory
// Grok filed it under. Regression: an empty Chat tab on a Grok session, or a
// reply drawn a word per line.
func TestAGrokSessionsUpdatesReadAsTheChatsTranscript(t *testing.T) {
	sessions := t.TempDir()
	dir := filepath.Join(sessions, url.PathEscape("/w/sessions/xrp"), conversation)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "updates.jsonl")
	lines := []string{
		chunk("user_message_chunk", "Fix the "),
		chunk("user_message_chunk", "wallet test"),
		chunk("agent_thought_chunk", "Run it first."),
		acpLine(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "bash", "kind": "execute", "status": "in_progress",
			"rawInput": map[string]any{"command": "pnpm test wallet"}}),
		acpLine(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed",
			"content": []any{map[string]any{"type": "content", "content": map[string]any{"type": "text", "text": "1 failed"}}}}),
		acpLine(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t2", "title": "search_replace", "kind": "edit", "status": "pending",
			"locations": []any{map[string]any{"path": "/w/src/wallet.ts"}}}),
		acpLine(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t2", "status": "completed",
			"content": []any{map[string]any{"type": "diff", "path": "/w/src/wallet.ts", "oldText": "reduce(add)", "newText": "reduce(add, 0)"}}}),
		acpLine(map[string]any{"sessionUpdate": "plan", "entries": []any{
			map[string]any{"content": "Fix reduce", "priority": "high", "status": "completed"},
		}}),
		chunk("agent_message_chunk", "Fixed: "),
		chunk("agent_message_chunk", "it had no initial value."),
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{GrokSessions: sessions}),
		domain.Session{Agent: domain.AgentGrok, Launch: domain.Launch{Conversation: conversation}}, sink)

	// The reply is whole once the chunks stop.
	chattest.Eventually(t, "the updates", func() bool { return len(sink.Entries()) == 9 })
	got := sink.Entries()
	if block := chattest.Block(got[0]); got[0]["type"] != "user" || block["text"] != "Fix the wallet test" {
		t.Fatalf("first entry = %v, want the prompt whole", got[0])
	}
	if block := chattest.Block(got[1]); block["type"] != "thinking" || block["thinking"] != "Run it first." {
		t.Fatalf("second entry = %v, want the thought", got[1])
	}
	bash := chattest.Block(got[2])
	if input, _ := bash["input"].(map[string]any); bash["name"] != "Bash" || input["command"] != "pnpm test wallet" {
		t.Fatalf("third entry = %v, want the command as Bash", got[2])
	}
	if result := chattest.Block(got[3]); result["tool_use_id"] != "t1" || result["content"] != "1 failed" {
		t.Fatalf("fourth entry = %v, want the command's output", got[3])
	}
	edit := chattest.Block(got[4])
	if input, _ := edit["input"].(map[string]any); edit["name"] != "Edit" || input["file_path"] != "/w/src/wallet.ts" ||
		input["old_string"] != "reduce(add)" || input["new_string"] != "reduce(add, 0)" {
		t.Fatalf("fifth entry = %v, want the edit with its diff", got[4])
	}
	if chattest.Block(got[5])["tool_use_id"] != "t2" {
		t.Fatalf("sixth entry = %v, want the edit's result", got[5])
	}
	if todo := chattest.Block(got[6]); todo["name"] != "TodoWrite" {
		t.Fatalf("seventh entry = %v, want the plan as the task list", got[6])
	}
	if reply := chattest.Block(got[8]); reply["text"] != "Fixed: it had no initial value." {
		t.Fatalf("last entry = %v, want the reply whole", got[8])
	}

	// The history ends with the reply, not at the end of the file, where
	// the reply is still held for its quiet. Regression: `end` sent first,
	// so a reconnect's replay was cut at it and the reply blinked out and
	// back.
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	sent := 0
	for _, batch := range sink.Got {
		sent += len(batch.Entries)
		if batch.History == app.HistoryEnd {
			if sent != 9 {
				t.Fatalf("the history ended after %d of 9 entries", sent)
			}
			return
		}
	}
	t.Fatal("the history never said it ended")
}

// A conversation Grok 1.0.116 wrote (testdata, its paths scrubbed), its
// model a stand-in: a command that failed, a read, an edit and a new file the
// person allowed, a search, a folder, a plan, a question, a command stopped
// and one refused. The chat it reads as is saved beside it. Regression: a
// change to the reader, or a new version of Grok, that loses one of them.
func TestASavedGrokConversationReadsAsItsSavedChat(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "conversation.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	sessions := t.TempDir()
	dir := filepath.Join(sessions, url.PathEscape("/home/dev/src/app"), conversation)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "updates.jsonl"), sample, 0o600); err != nil {
		t.Fatal(err)
	}
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{GrokSessions: sessions}),
		domain.Session{Agent: domain.AgentGrok, Launch: domain.Launch{Conversation: conversation}}, sink)
	chattest.Eventually(t, "the conversation", sink.HistoryEnded)
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

// A command that prints nothing shows nothing. Regression: `mkdir` or
// `git add` drawn with the JSON Grok keeps of the run, its paths included.
func TestASilentCommandShowsNoOutput(t *testing.T) {
	reader := grok.Conversations{}.Transcriber()
	reader.Line([]byte(acpLine(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "run_terminal_command",
		"rawInput": map[string]any{"command": "mkdir notes"}, "_meta": map[string]any{"x.ai/tool": map[string]any{"name": "run_terminal_command"}}})), 0)
	got := reader.Line([]byte(acpLine(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed",
		"content":   []any{map[string]any{"type": "content", "content": map[string]any{"type": "text", "text": ""}}},
		"rawOutput": map[string]any{"type": "Bash", "output": []int{}, "output_for_prompt": "exit: 0\n", "exit_code": 0, "command": "mkdir notes"}})), 0)
	if len(got) != 1 || strings.Contains(string(got[0]), `"content":"`) || strings.Contains(string(got[0]), "is_error") {
		t.Fatalf("result = %s, want one with no output", got)
	}
}

// An image sent to Grok, which its session keeps as an ACP image block,
// reaches the chat as a picture; a linked file stays counted. Regression:
// "1 file attached" in place of the image.
func TestAnImageSentToGrokReachesTheChatAsAPreview(t *testing.T) {
	sessions := t.TempDir()
	dir := filepath.Join(sessions, url.PathEscape("/w/sessions/xrp"), conversation)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	file := func(content map[string]any) string {
		return acpLine(map[string]any{"sessionUpdate": "user_message_chunk", "content": content})
	}
	lines := []string{
		chunk("user_message_chunk", "Match this"),
		file(map[string]any{"type": "image", "mimeType": "image/png", "data": chattest.Picture(t, 40, 10)}),
		file(map[string]any{"type": "resource_link", "uri": "file:///w/notes.pdf"}),
		chunk("agent_message_chunk", "Done."),
	}
	if err := os.WriteFile(filepath.Join(dir, "updates.jsonl"), []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{GrokSessions: sessions}),
		domain.Session{Agent: domain.AgentGrok, Launch: domain.Launch{Conversation: conversation}}, sink)

	chattest.Eventually(t, "the prompt", func() bool { return len(sink.Entries()) > 0 })
	if previews := chattest.Previews(t, sink.Entries()[0]); !slices.Equal(previews, []image.Point{{X: 40, Y: 10}, {}}) {
		t.Fatalf("previews = %v, want the image's and none for the file", previews)
	}
}

// A chat of Grok's goes tail first. What breaks this: a page cut between the
// chunks of one prompt or one reply, which then reads as two or is lost.
func TestAGrokChatGoesTailFirst(t *testing.T) {
	var turns []string
	for range 50 {
		turns = append(turns,
			chunk("user_message_chunk", "Fix the "), chunk("user_message_chunk", "wallet test"),
			chunk("agent_thought_chunk", "Run it first."),
			acpLine(map[string]any{"sessionUpdate": "tool_call", "toolCallId": "t1", "title": "bash", "kind": "execute", "status": "in_progress",
				"rawInput": map[string]any{"command": "pnpm test wallet"}}),
			acpLine(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed"}),
			chunk("agent_message_chunk", "Fixed: "), chunk("agent_message_chunk", "it had no initial value."))
	}
	// Between them, a turn that sends more than one page may.
	long := []string{chunk("user_message_chunk", "And the rest")}
	for range 100 {
		long = append(long, chunk("agent_thought_chunk", strings.Repeat("t", 8<<10)),
			chunk("agent_message_chunk", strings.Repeat("z", 20<<10)), chunk("agent_message_chunk", strings.Repeat("y", 20<<10)))
	}
	lines := slices.Concat(turns, long, turns)
	tailFirst(t, lines)
}

// One turn too long to find its opening near the end is cut inside, wherever
// the size of what follows puts the cut. What breaks this: a call that lost its
// name and file, or a reply cut between its chunks that reads as two.
func TestAGrokTurnCutInsideKeepsItsCallsAndRepliesWhole(t *testing.T) {
	for i, line := range []string{"a reply's first chunk", "its second", "a call", "the call's end"} {
		t.Run(line, func(t *testing.T) {
			lines := []string{chunk("user_message_chunk", "Write them all")}
			for step := range 150 {
				id := fmt.Sprintf("t%d", step)
				lines = append(lines,
					chunk("agent_message_chunk", strings.Repeat("a", 10<<10)), chunk("agent_message_chunk", strings.Repeat("b", 10<<10)),
					acpLine(map[string]any{"sessionUpdate": "tool_call", "toolCallId": id, "title": "write", "kind": "edit", "status": "in_progress",
						"rawInput": map[string]any{"file_path": "/" + id, "content": strings.Repeat("c", 10<<10)}}),
					acpLine(map[string]any{"sessionUpdate": "tool_call_update", "toolCallId": id, "status": "completed",
						"rawOutput": map[string]any{"output": strings.Repeat("d", 10<<10)}}))
			}
			tailFirst(t, append(lines, chunk("agent_thought_chunk", strings.Repeat("t", (i+1)*10<<10))))
		})
	}
}

// tailFirst holds a conversation of lines to chattest.TailFirst.
func tailFirst(t *testing.T, lines []string) {
	t.Helper()
	sessions := t.TempDir()
	dir := filepath.Join(sessions, "w", conversation)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "updates.jsonl"), []byte(strings.Join(lines, "\n")+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	chattest.TailFirst(t, transcript.New(transcript.Options{GrokSessions: sessions}),
		domain.Session{Agent: domain.AgentGrok, Launch: domain.Launch{Conversation: conversation}})
}
