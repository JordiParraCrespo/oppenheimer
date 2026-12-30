package antigravity_test

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/encoding/protowire"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func nested(number protowire.Number, value []byte) []byte {
	return protowire.AppendBytes(protowire.AppendTag(nil, number, protowire.BytesType), value)
}

// agyErrorStep is an error step's payload as agy 1.6.4 writes it: what kind of
// step it is, when it was made, and the error's title and message. Only the
// error that ended the turn has a title.
func agyErrorStep(title, message string, at time.Time) []byte {
	seconds := protowire.AppendVarint(protowire.AppendTag(nil, 1, protowire.VarintType), uint64(at.Unix())) //nolint:gosec // a test's time
	details := nested(2, []byte(message))
	if title != "" {
		details = append(nested(1, []byte(title)), details...)
	}
	payload := protowire.AppendVarint(protowire.AppendTag(nil, 1, protowire.VarintType), 17)
	payload = append(payload, nested(5, nested(1, seconds))...)
	return append(payload, nested(24, nested(3, details))...)
}

// A turn that failed says why, though agy keeps that out of the transcript,
// and one agy tries again goes on until it gives up. Regressions: "You stopped
// this turn" over a request the API refused, and a turn that read as over,
// with every message after it sent, while agy was still trying. A bot
// reads each try off a page, from wherever it reads on.
func TestAnAntigravityTurnThatFailsSaysWhy(t *testing.T) {
	const ended = "Agent execution terminated due to error."
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	open := func(path, schema string) *sql.DB {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		db, err := sql.Open("sqlite", path)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		if _, err := db.Exec(schema); err != nil {
			t.Fatal(err)
		}
		return db
	}
	exec := func(db *sql.DB, query string, args ...any) {
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	summaries := open(filepath.Join(home, "conversation_summaries.db"),
		`CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, status text, last_user_input_step_index integer);
		INSERT INTO conversation_summaries VALUES ('conv-1', 'CASCADE_RUN_STATUS_RUNNING', 2)`)
	steps := open(filepath.Join(home, "conversations", "conv-1.db"),
		`CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, step_payload blob)`)
	const quota = "Error 429, Message: You exceeded your quota, see your plan., Status: RESOURCE_EXHAUSTED, Details: []"
	exec(steps, `INSERT INTO steps VALUES (1, 17, ?), (3, 17, ?)`,
		agyErrorStep(ended, "agent executor error: generating and executing: Error 400, Message: No images., Status: INVALID_ARGUMENT, Details: []", now),
		agyErrorStep("", "API error (attempt 1): "+quota, now))
	writeAgyTranscript(t, home, "conv-1", strings.Join([]string{agyPrompt,
		`{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go on"}`,
		`{"step_index":3,"source":"SYSTEM","type":"ERROR_MESSAGE","status":"DONE","error":"API error (attempt 1): ` + quota + `","error_code":429}`,
	}, "\n")+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	sink := &chattest.Recorder{}
	reader := transcript.New(transcript.Options{AntigravityHome: home})
	session := domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}
	chattest.Follow(t, reader, session, sink)

	chattest.Eventually(t, "the history", sink.HistoryEnded)
	time.Sleep(2500 * time.Millisecond)
	got := sink.Entries()
	if len(got) != 3 || chattest.Block(got[1])["text"] != "**API error 400**: No images." {
		t.Fatalf("entries = %v, want the refused prompt, its error and the prompt agy is still trying", got)
	}

	exec(steps, `INSERT INTO steps VALUES (4, 17, ?)`, agyErrorStep(ended, "agent executor error: generating and executing: "+quota, now))
	exec(summaries, `UPDATE conversation_summaries SET status = 'CASCADE_RUN_STATUS_IDLE'`)
	chattest.Eventually(t, "the turn's end", func() bool { return len(sink.Entries()) >= 4 })
	got = sink.Entries()
	if len(got) != 4 || chattest.Block(got[3])["text"] != "**API error 429**: You exceeded your quota, see your plan." {
		t.Fatalf("entries = %v, want the turn ended on its error, once", got)
	}

	page := app.TranscriptPageRequest{EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: 3}
	// Four entries do not fit, so the tail is the last turn, without how the
	// one before it ended.
	if tail, err := reader.ReadPage(session, page); err != nil || !tail.AtEnd || len(tail.Entries) != 2 ||
		!strings.Contains(tail.Entries[0], "go on") {
		t.Fatalf("page = %+v (%v), want the last turn alone", tail, err)
	}
	page.Conversation = "another conversation, so the page is this one's start"
	first, err := reader.ReadPage(session, page)
	if err != nil || len(first.Entries) != 3 || !strings.Contains(first.Entries[1], "No images.") {
		t.Fatalf("page = %+v (%v), want both prompts and the first one's error", first, err)
	}
	page.Conversation, page.After = first.Conversation, first.Next
	if rest, err := reader.ReadPage(session, page); err != nil || !rest.AtEnd || len(rest.Entries) != 1 ||
		!strings.Contains(rest.Entries[0], "You exceeded your quota") {
		t.Fatalf("page = %+v (%v), want the try that failed", rest, err)
	}
}

// What breaks this: a page's reader that starts with nothing before it, so a
// request agy refused is on no page once its prompt ended the one before.
func TestAnAntigravityFailureIsOnThePageAfterItsPrompt(t *testing.T) {
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	path := filepath.Join(home, "conversations", "conv-1.db")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	steps, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = steps.Close() })
	if _, err := steps.Exec(`CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, step_payload blob); INSERT INTO steps VALUES (1, 17, ?)`,
		agyErrorStep("Agent execution terminated due to error.", "Error 400, Message: No images., Status: INVALID_ARGUMENT, Details: []", now)); err != nil {
		t.Fatal(err)
	}
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	reader := transcript.New(transcript.Options{AntigravityHome: home})
	session := domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}
	const next = `{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go on"}` + "\n" +
		`{"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"Done."}` + "\n" +
		`{"step_index":4,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"thanks"}` + "\n"

	for _, limit := range []int{1, 2, 3, 50} {
		page := app.TranscriptPageRequest{EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: limit}
		var got []string
		read := func() {
			for {
				rest, err := reader.ReadPage(session, page)
				if err != nil || rest.Restarted {
					t.Fatalf("page = %+v (%v), want it to read on", rest, err)
				}
				got = append(got, rest.Entries...)
				page.Conversation, page.After = rest.Conversation, rest.Next
				if rest.AtEnd {
					return
				}
			}
		}
		writeAgyTranscript(t, home, "conv-1", agyPrompt+"\n", now)
		read()
		writeAgyTranscript(t, home, "conv-1", agyPrompt+"\n"+next, now)
		read()
		all := strings.Join(got, "\n")
		if strings.Count(all, "No images.") != 1 {
			t.Errorf("at %d a page, entries = %v, want the first prompt's error, once", limit, got)
		}
		if want := 5; limit > 1 && len(got) != want {
			t.Errorf("at %d a page, %d entries, want %d", limit, len(got), want)
		}
	}
}

// How a turn failed is in agy's database, and is said once the next prompt is
// there. What breaks this: an older page that ends between the two, or that
// does not know its conversation, leaves the turn without its error.
func TestAnAntigravityChatOfFailuresGoesTailFirst(t *testing.T) {
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	path := filepath.Join(home, "conversations", "conv-1.db")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	steps, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = steps.Close() })
	if _, err := steps.Exec(`CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, step_payload blob)`); err != nil {
		t.Fatal(err)
	}
	var lines []string
	for turn := range 100 {
		at := turn * 3
		lines = append(lines, fmt.Sprintf(`{"step_index":%d,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"Prompt %d"}`, at, turn))
		if turn%2 == 0 {
			// The person stopped this one between two tries.
			lines = append(lines, fmt.Sprintf(`{"step_index":%d,"source":"SYSTEM","type":"ERROR_MESSAGE","status":"DONE","error":"API error (attempt 1): busy"}`, at+1))
			continue
		}
		if _, err := steps.Exec(`INSERT INTO steps VALUES (?, 17, ?)`, at+1,
			agyErrorStep("Agent execution terminated due to error.", fmt.Sprintf("Error 400, Message: Failure %d., Status: INVALID_ARGUMENT, Details: []", turn), now)); err != nil {
			t.Fatal(err)
		}
	}
	writeAgyTranscript(t, home, "conv-1", strings.Join(lines, "\n")+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	chattest.TailFirst(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)})
}
