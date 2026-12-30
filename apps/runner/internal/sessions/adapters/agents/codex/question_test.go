package codex_test

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Two questions as Codex 0.180.0 wrote them, the first answered in the
// person's own words. Regressions: a question drawn as a call with no way to
// answer it but the terminal; the keys of another agent's picker, for one
// that does not name Codex's; and an answer that says "None of the above",
// or nothing, because Codex keeps it by the question's id. The third is one
// the person left with Escape, and the fourth an answer that says the words
// Codex writes for that.
func TestACodexQuestionReadsAsOneTheConsoleAnswers(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	now := time.Now()
	writeRollout(t, sessions, "asked", now,
		rolloutLine("session_meta", map[string]any{"id": "0194", "cwd": filepath.Clean(worktree), "source": "cli"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "request_user_input", "call_id": "call_66",
			"arguments": `{"questions":[` +
				`{"id":"db","header":"Database","question":"Which database should I use?","options":[{"label":"Postgres","description":"What the repo uses."},{"label":"SQLite","description":"Lighter."}]},` +
				`{"id":"host","header":"Host","question":"Where does it run?","options":[{"label":"Here","description":"A"},{"label":"There","description":"B"}]}]}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_66",
			"output": `{"answers":{"db":{"answers":["None of the above","user_note: use duckdb"]},"host":{"answers":["Here"]}}}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "request_user_input", "call_id": "call_67",
			"arguments": `{"questions":[{"id":"db","header":"Database","question":"Which one?","options":[{"label":"Postgres"},{"label":"SQLite"}]}]}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_67",
			"output": "aborted by user after 2.8s"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "request_user_input", "call_id": "call_68",
			"arguments": `{"questions":[{"id":"copy","header":"Copy","question":"What should it say?","options":[{"label":"Stopped"},{"label":"Cancelled"}]}]}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_68",
			"output": `{"answers":{"copy":{"answers":["None of the above","user_note: say aborted by user"]}}}`}),
	)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: now.Add(-time.Hour)}, sink)

	chattest.Eventually(t, "the questions and what came of them", func() bool { return len(sink.Entries()) == 6 })
	got := sink.Entries()
	call := chattest.Block(got[0])
	input, _ := call["input"].(map[string]any)
	questions, _ := input["questions"].([]any)
	if call["name"] != "AskUserQuestion" || input["dialog"] != "codex" || len(questions) != 2 {
		t.Fatalf("call = %v, want both questions, in Codex's dialog", call)
	}
	content, _ := chattest.Block(got[1])["content"].(string)
	var result struct {
		Answers map[string]string `json:"answers"`
	}
	if err := json.Unmarshal([]byte(content), &result); err != nil ||
		result.Answers["Which database should I use?"] != "use duckdb" || result.Answers["Where does it run?"] != "Here" {
		t.Fatalf("result = %q, want each question's answer by its words", content)
	}
	if left := chattest.Block(got[3]); left["is_error"] != true {
		t.Fatalf("result = %v, want a question left with Escape as one dismissed", left)
	}
	quoted := chattest.Block(got[5])
	if said, _ := quoted["content"].(string); quoted["is_error"] == true || !strings.Contains(said, "say aborted by user") {
		t.Fatalf("result = %v, want an answer that says the words of a dismissal as an answer", quoted)
	}
}
