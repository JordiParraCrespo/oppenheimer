package hermes_test

import (
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// clarified is what a chat shows of a `clarify` and its reply.
func clarified(t *testing.T, args map[string]any, reply string) []string {
	t.Helper()
	db, reader, session := displayed(t)
	message(t, db, "s1", "assistant", "", map[string]any{"tool_calls": []any{call("c1", "clarify", args)}})
	message(t, db, "s1", "tool", reply, map[string]any{"tool_call_id": "c1"})
	page, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Entries) != 2 {
		t.Fatalf("read %d entries, want the question and its reply", len(page.Entries))
	}
	return page.Entries
}

// What breaks this: a question the chat cannot answer, or whose rows it counts
// otherwise than Hermes, which numbers four at most and drops the blank ones.
func TestAHermesQuestionReadsAsOneTheConsoleAnswers(t *testing.T) {
	entries := clarified(t, map[string]any{"questions": []any{
		map[string]any{"question": " Which ones? ", "multi_select": true, "choices": []any{"Zero", " ", "None", "Both", "All", "Fifth"}},
		map[string]any{"question": "Which name?", "choices": []any{"total", "sum"}},
	}}, `{"responses":[{"question":"Which ones?","status":"answered","user_response":["Zero","my own"]},`+
		`{"question":"Which name?","status":"answered","user_response":"sum"}],"outcome":"submitted"}`)
	for _, want := range []string{
		`"name":"AskUserQuestion"`, `"dialog":"hermes"`, `"question":"Which ones?"`, `"multiSelect":true`,
		`"options":[{"label":"Zero"},{"label":"None"},{"label":"Both"},{"label":"All"}]`,
		`"options":[{"label":"total"},{"label":"sum"}]`,
	} {
		if !strings.Contains(entries[0], want) {
			t.Errorf("the question = %s, want %s in it", entries[0], want)
		}
	}
	if want := `{\"answers\":{\"Which name?\":\"sum\",\"Which ones?\":\"Zero, my own\"}}`; !strings.Contains(entries[1], want) {
		t.Errorf("the answers = %s, want %s", entries[1], want)
	}
}

// What breaks this: a picker with nothing to pick, or an answer said to have
// been given to a question that timed out.
func TestAHermesQuestionTheConsoleCannotAnswerStaysTheTerminals(t *testing.T) {
	reply := `{"responses":[{"question":"What name?","status":"unanswered","user_response":null}],"outcome":"timed_out"}`
	entries := clarified(t, map[string]any{"questions": []any{
		map[string]any{"question": "Which?", "choices": []any{"One"}},
		map[string]any{"question": "What name?"},
	}}, reply)
	if !strings.Contains(entries[0], `"name":"clarify"`) {
		t.Errorf("the question = %s, want it left as Hermes' own call", entries[0])
	}
	if !strings.Contains(entries[1], "timed_out") || strings.Contains(entries[1], `\"answers\"`) {
		t.Errorf("the reply = %s, want Hermes' own", entries[1])
	}
}

// What breaks this: a question the person closed drawn as one nobody answered.
func TestAHermesQuestionDismissedReadsAsSo(t *testing.T) {
	args := map[string]any{"questions": []any{map[string]any{"question": "Which?", "choices": []any{"One", "Two"}}}}
	for outcome, want := range map[string]bool{"cancelled": true, "timed_out": false} {
		entries := clarified(t, args, `{"responses":[{"question":"Which?","status":"unanswered","user_response":null}],"outcome":"`+outcome+`"}`)
		if got := strings.Contains(entries[1], `"is_error":true`); got != want {
			t.Errorf("%s: dismissed = %v, want %v", outcome, got, want)
		}
	}
}

// What breaks this: a turn that failed saying only "Your request was not
// processed", with why on the terminal alone.
func TestAFailedHermesTurnSaysWhy(t *testing.T) {
	db, reader, session := displayed(t)
	message(t, db, "s1", "assistant", "Your request was not processed.", nil)
	exec(t, db, `UPDATE messages SET display_metadata = ?`, `{"error":"HTTP 429: over your limit.","error_surface":{"code":"rate_limit"}}`)
	page, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if want := `Your request was not processed.\n\n**Error**: HTTP 429: over your limit.`; len(page.Entries) != 1 || !strings.Contains(page.Entries[0], want) {
		t.Fatalf("the turn = %v, want %s", page.Entries, want)
	}
}

// What breaks this: a denied command answered in the chat with what Hermes
// tells its model never to do again.
func TestADeniedHermesCommandSaysSoToThePerson(t *testing.T) {
	db, reader, session := displayed(t)
	message(t, db, "s1", "assistant", "", map[string]any{
		"tool_calls": []any{call("c1", "terminal", map[string]any{"command": "rm -rf build"})},
	})
	message(t, db, "s1", "tool", `{"output":"","exit_code":-1,"error":"BLOCKED: Do NOT retry.","status":"blocked","user_summary":"You denied this command."}`,
		map[string]any{"tool_call_id": "c1"})
	message(t, db, "s1", "assistant", "", map[string]any{
		"tool_calls": []any{call("c2", "terminal", map[string]any{"command": "mkfs"})},
	})
	message(t, db, "s1", "tool", `{"output":"","exit_code":-1,"error":"BLOCKED: hardline.","status":"blocked"}`,
		map[string]any{"tool_call_id": "c2"})
	page, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	if last := page.Entries[len(page.Entries)-3]; !strings.Contains(last, `"content":"You denied this command."`) || !strings.Contains(last, `"is_error":true`) {
		t.Fatalf("the reply = %s, want what Hermes says to the person, failed", last)
	}
	if last := page.Entries[len(page.Entries)-1]; !strings.Contains(last, "BLOCKED: hardline.") {
		t.Fatalf("the reply = %s, want the reason Hermes gave, with nothing said to the person", last)
	}
}
