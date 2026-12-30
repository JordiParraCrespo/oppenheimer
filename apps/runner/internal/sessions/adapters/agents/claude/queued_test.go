package claude_test

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// queued is the line Claude Code 2.1.358 writes for a message it takes from
// its queue while it works: an attachment, and no `user` line beside it.
// attachment is the fields that tell one kind from another.
func queued(uuid, prompt, attachment string) string {
	return `{"parentUuid":"r-1","isSidechain":false,"attachment":{"type":"queued_command","prompt":` + prompt +
		`,"source_uuid":"37d971cd-8f7e-4d36-ab94-4b637f08f622",` + attachment +
		`},"type":"attachment","uuid":"` + uuid + `","timestamp":"2026-12-30T00:11:14.277Z","userType":"external"}`
}

const (
	fromPerson = `"commandMode":"prompt","origin":{"kind":"human"},"humanTurn":true`
	callLine   = `{"type":"assistant","uuid":"a-1","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Bash","input":{"command":"sleep 12"}}]}}`
	resultLine = `{"type":"user","uuid":"r-1","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1","content":"ok"}]}}`
)

func decoded(t *testing.T, entry string) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal([]byte(entry), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// A message the person sent while Claude Code worked is in the chat where the
// agent took it, as a `user` line would be, with its image. Regression: the
// chat showed the agent's answer with nothing above it saying what was asked.
func TestAMessageSentWhileClaudeCodeWorksIsInTheChat(t *testing.T) {
	picture := `{"type":"image","source":{"type":"base64","media_type":"image/png","data":"iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAK0lEQVR4nO3NMQ0AAAgDsElBKpKRgAw4mvRvqudExGKxWCwWi8VisVj8N16/AlNqnx2mKAAAAABJRU5ErkJggg=="}}`
	projects := write(t, promptLine, callLine, resultLine,
		queued("q-1", `"and only words"`, fromPerson),
		queued("q-2", `[{"type":"text","text":"Match this mockup[Image #1]"},`+picture+`]`, fromPerson),
		answerLine)
	sink := &chattest.Recorder{}
	chattest.Follow(t, readerOf(projects), session, sink)
	chattest.Eventually(t, "the history", sink.HistoryEnded)

	entries := sink.Entries()
	if len(entries) != 6 {
		t.Fatalf("%d entries, want the 6 lines: %v", len(entries), entries)
	}
	words, withImage := entries[3], entries[4]
	if words["type"] != "user" || words["uuid"] != "q-1" || words["timestamp"] != "2026-12-30T00:11:14.277Z" {
		t.Fatalf("the message's entry = %v", words)
	}
	if message := words["message"].(map[string]any); message["role"] != "user" || message["content"] != "and only words" {
		t.Fatalf("the message = %v", message)
	}
	blocks := chattest.Blocks(withImage)
	if len(blocks) != 2 || blocks[0]["text"] != "Match this mockup[Image #1]" || blocks[1]["type"] != "image" || blocks[1]["source"] == nil {
		t.Fatalf("the message with an image = %v", blocks)
	}
}

// What the CLI or another agent put in the queue is not something the person
// said, and neither is any other attachment.
func TestWhatThePersonDidNotQueueStaysOutOfTheChat(t *testing.T) {
	for _, tc := range []struct{ name, line string }{
		{"a background task's end", queued("q-1", `"<task-notification></task-notification>"`, `"commandMode":"task-notification"`)},
		{"another agent's message", queued("q-1", `"Status?"`, `"commandMode":"prompt","origin":{"kind":"peer","from":"b2"}`)},
		{"no origin", queued("q-1", `"Continue"`, `"commandMode":"prompt"`)},
		{"the CLI's own note", queued("q-1", `"Continue"`, fromPerson+`,"isMeta":true`)},
		{"another attachment", `{"type":"attachment","uuid":"q-1","attachment":{"type":"date","prompt":"x","origin":{"kind":"human"}}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			page := pageOf(t, write(t, promptLine, tc.line, answerLine), app.TranscriptPageRequest{})
			if len(page.Entries) != 2 || strings.Contains(strings.Join(page.Entries, ""), "q-1") {
				t.Fatalf("entries = %v, want the prompt and the answer alone", page.Entries)
			}
		})
	}
}

// A long message sent while the agent worked is whole on a page, as one sent
// to an idle agent is.
func TestALongMessageSentWhileClaudeCodeWorksIsWholeOnAPage(t *testing.T) {
	text := strings.Repeat("línea pegada ✓\n", 4_000)
	prompt, _ := json.Marshal(text)
	page := pageOf(t, write(t, queued("q-1", string(prompt), fromPerson)), app.TranscriptPageRequest{})
	joined, pieces := joinPieces(t, page.Entries)
	if joined != text || pieces[0].UUID != "q-1" || decoded(t, page.Entries[0])["type"] != "user" {
		t.Fatalf("joined %d bytes of %d", len(joined), len(text))
	}
}

// A message sent while the agent worked opens a turn, so a tail can start at
// it. Regression: a session steered through one long turn had no cut in it,
// and its tail went back to the message that started the turn.
func TestAMessageSentWhileClaudeCodeWorksOpensATurn(t *testing.T) {
	lines := []string{promptLine}
	for i := range 40 {
		lines = append(lines, queued(fmt.Sprintf("q-%d", i), `"Go on"`, fromPerson), answerLine)
	}
	page := pageOf(t, write(t, lines...), app.TranscriptPageRequest{})
	first := decoded(t, page.Entries[0])
	if uuid, _ := first["uuid"].(string); page.From == 0 || !strings.HasPrefix(uuid, "q-") {
		t.Fatalf("the tail starts at byte %d with %v, want a later message", page.From, first)
	}
}
