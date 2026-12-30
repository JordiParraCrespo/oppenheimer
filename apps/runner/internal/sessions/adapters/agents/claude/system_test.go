package claude_test

import (
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/claude"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// system is a line Claude Code 2.1.358 writes of its own: its text is the
// line's, with no message.
func system(subtype, content string) string {
	return `{"parentUuid":"a-1","isSidechain":false,"type":"system","subtype":"` + subtype + `","content":"` + content +
		`","timestamp":"2026-12-30T09:37:35.295Z","uuid":"s-1","isMeta":false,"userType":"external"}`
}

// The recap Claude Code leaves for a person who was away is in the chat, as
// the CLI's own line and not as something the person or the agent said.
// Regression: the terminal showed it and the chat did not.
func TestARecapIsInTheChat(t *testing.T) {
	text := "The migration is pushed. Next is a final test."
	page := pageOf(t, write(t, promptLine, answerLine, system("away_summary", text)), app.TranscriptPageRequest{})
	if len(page.Entries) != 3 {
		t.Fatalf("%d entries, want the prompt, the answer and the recap: %v", len(page.Entries), page.Entries)
	}
	recap := decoded(t, page.Entries[2])
	if recap["type"] != "system" || recap["subtype"] != "away_summary" || recap["uuid"] != "s-1" || recap["timestamp"] != "2026-12-30T09:37:35.295Z" {
		t.Fatalf("the recap's entry = %v", recap)
	}
	if message := recap["message"].(map[string]any); message["role"] != "system" || message["content"] != text {
		t.Fatalf("the recap = %v", message)
	}
}

// What a slash command printed reaches the chat as the `user` line Claude Code writes for other commands. Regression: `/recap` and `/cost` showed
// nothing under them, and their turn never ended.
func TestWhatACommandPrintedIsInTheChat(t *testing.T) {
	for _, stream := range []string{"stdout", "stderr"} {
		text := "<local-command-" + stream + ">Total cost: $0.42</local-command-" + stream + ">"
		page := pageOf(t, write(t, promptLine, system("local_command", text)), app.TranscriptPageRequest{})
		if len(page.Entries) != 2 {
			t.Fatalf("%s: %d entries, want the prompt and the output: %v", stream, len(page.Entries), page.Entries)
		}
		output := decoded(t, page.Entries[1])
		message := output["message"].(map[string]any)
		if output["type"] != "user" || output["subtype"] != nil || message["role"] != "user" || message["content"] != text {
			t.Fatalf("%s: the output's entry = %v", stream, output)
		}
	}
}

// Claude Code 2.1.358 writes `/context all` itself as a `system` line too. It is
// sent as the person's, and the history can be cut before it. Regression: the output alone landed on the
// turn before.
func TestACommandWrittenAsASystemLineOpensItsTurn(t *testing.T) {
	line := system("local_command", "<command-name>/context</command-name>\\n<command-args>all</command-args>")
	page := pageOf(t, write(t, promptLine, answerLine, line), app.TranscriptPageRequest{})
	if len(page.Entries) != 3 {
		t.Fatalf("%d entries, want the prompt, the answer and the command: %v", len(page.Entries), page.Entries)
	}
	if command := decoded(t, page.Entries[2]); command["type"] != "user" || command["message"].(map[string]any)["role"] != "user" {
		t.Fatalf("the command's entry = %v", command)
	}
	if !(claude.Conversations{}).OpensTurn([]byte(line), nil) {
		t.Fatal("the command opens no turn")
	}
}

// A task the last process left unfinished says that no turn starts for it,
// whatever its status, and any other says nothing.
func TestATaskLeftUnfinishedSaysTheAgentDoesNotTakeItUp(t *testing.T) {
	note := `{"type":"user","uuid":"n-1","message":{"role":"user","content":"<task-notification><status>failed</status></task-notification>"}`
	page := pageOf(t, write(t, note+`,"queueTranscriptOnly":true}`, note+`}`), app.TranscriptPageRequest{})
	if len(page.Entries) != 2 {
		t.Fatalf("entries = %v", page.Entries)
	}
	if left := decoded(t, page.Entries[0])["queueTranscriptOnly"]; left != true {
		t.Fatalf("the unfinished task's flag = %v", left)
	}
	if live := decoded(t, page.Entries[1])["queueTranscriptOnly"]; live != nil {
		t.Fatalf("a live task's flag = %v, want none", live)
	}
}

// The rest of what Claude Code notes for itself stays out.
func TestTheCLIsOtherSystemLinesStayOutOfTheChat(t *testing.T) {
	for _, tc := range []struct{ name, line string }{
		{"a turn's duration", `{"type":"system","subtype":"turn_duration","durationMs":1519,"uuid":"s-1","isMeta":false}`},
		{"an empty recap", system("away_summary", "")},
		{"another local line", system("local_command", "Copied to the clipboard")},
		{"another subtype", system("informational", "Compacted while idle")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			page := pageOf(t, write(t, promptLine, tc.line, answerLine), app.TranscriptPageRequest{})
			if len(page.Entries) != 2 || strings.Contains(strings.Join(page.Entries, ""), "s-1") {
				t.Fatalf("entries = %v, want the prompt and the answer alone", page.Entries)
			}
		})
	}
}
