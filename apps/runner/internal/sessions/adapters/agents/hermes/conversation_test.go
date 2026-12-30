package hermes_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// schema is the part of Hermes' `state.db` the reader reads, as
// hermes-agent's `persistence/sqlite/_schema_ddl.py` declares it.
const schema = `
CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    parent_session_id TEXT,
    started_at REAL NOT NULL,
    ended_at REAL,
    end_reason TEXT,
    cwd TEXT,
    transcript_revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id),
    role TEXT NOT NULL,
    content TEXT,
    tool_call_id TEXT,
    tool_calls TEXT,
    tool_name TEXT,
    timestamp REAL NOT NULL,
    reasoning TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    compacted INTEGER NOT NULL DEFAULT 0
);`

// home is a Hermes home with its database, in WAL mode as Hermes
// keeps it, and a writer standing in for Hermes.
func home(t *testing.T) (string, *sql.DB) {
	t.Helper()
	return homeOf(t, schema)
}

// homeOf is a Hermes home whose database has tables.
func homeOf(t *testing.T, tables string) (string, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "state.db")
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.Exec(tables); err != nil {
		t.Fatal(err)
	}
	return path, db
}

func exec(t *testing.T, db *sql.DB, query string, args ...any) {
	t.Helper()
	if _, err := db.Exec(query, args...); err != nil {
		t.Fatal(err)
	}
}

func conversation(t *testing.T, db *sql.DB, id, source, cwd string, started time.Time) {
	t.Helper()
	exec(t, db, `INSERT INTO sessions (id, source, cwd, started_at) VALUES (?, ?, ?, ?)`,
		id, source, cwd, float64(started.UnixMilli())/1000)
}

func message(t *testing.T, db *sql.DB, session, role, content string, extra map[string]any) {
	t.Helper()
	var calls, callID, reasoning any
	if v, ok := extra["tool_calls"]; ok {
		encoded, _ := json.Marshal(v)
		calls = string(encoded)
	}
	callID, reasoning = extra["tool_call_id"], extra["reasoning"]
	exec(t, db, `INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, reasoning, timestamp)
		VALUES (?, ?, ?, ?, ?, ?, ?)`, session, role, content, calls, callID, reasoning, float64(time.Now().UnixMilli())/1000)
}

func call(id, name string, args map[string]any) map[string]any {
	encoded, _ := json.Marshal(args)
	return map[string]any{"id": id, "type": "function", "function": map[string]any{"name": name, "arguments": string(encoded)}}
}

// A Hermes session's conversation, rows in Hermes' database rather than a
// file, reaches the chat as the transcript it already draws: the prompt, a
// thought, a command as Bash and its output, a replacement as an Edit, the
// reply, and the end of the history. It is the CLI conversation started in
// the session's worktree since the session was created; an older one there,
// a subagent's that inherited the folder and another worktree's are not.
// Regression: an empty Chat tab on a Hermes session.
func TestAHermesSessionsConversationReadsAsTheChat(t *testing.T) {
	path, db := home(t)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	conversation(t, db, "old", "cli", worktree, created.Add(-time.Hour))
	message(t, db, "old", "user", "an earlier conversation", nil)
	conversation(t, db, "20261123_x", "cli", worktree, created.Add(time.Second))
	message(t, db, "20261123_x", "user", "Fix the wallet test", nil)
	message(t, db, "20261123_x", "assistant", "", map[string]any{
		"reasoning":  "Run it first.",
		"tool_calls": []any{call("c1", "terminal", map[string]any{"command": "pnpm test wallet"})},
	})
	message(t, db, "20261123_x", "tool", `{"output": "1 failed", "exit_code": 1}`, map[string]any{"tool_call_id": "c1"})
	message(t, db, "20261123_x", "assistant", "", map[string]any{
		"tool_calls": []any{call("c2", "patch", map[string]any{
			"path": "src/wallet.ts", "old_string": "reduce(add)", "new_string": "reduce(add, 0)",
		})},
	})
	message(t, db, "20261123_x", "tool", `{"success": true}`, map[string]any{"tool_call_id": "c2"})
	message(t, db, "20261123_x", "assistant", "Fixed: it had no initial value.", nil)
	conversation(t, db, "sub", "subagent", worktree, created.Add(2*time.Second))
	message(t, db, "sub", "user", "a subagent's task", nil)
	conversation(t, db, "elsewhere", "cli", t.TempDir(), created.Add(3*time.Second))
	message(t, db, "elsewhere", "user", "another worktree", nil)

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}, sink)

	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 6 })
	got := sink.Entries()
	if block := chattest.Block(got[0]); got[0]["type"] != "user" || block["text"] != "Fix the wallet test" {
		t.Fatalf("first entry = %v, want the prompt", got[0])
	}
	if block := chattest.Block(got[1]); block["type"] != "thinking" || block["thinking"] != "Run it first." {
		t.Fatalf("second entry = %v, want the thought first", got[1])
	}
	blocks := got[1]["message"].(map[string]any)["content"].([]any)
	bash := blocks[1].(map[string]any)
	if input, _ := bash["input"].(map[string]any); bash["name"] != "Bash" || input["command"] != "pnpm test wallet" {
		t.Fatalf("second entry's call = %v, want the command as Bash", bash)
	}
	if result := chattest.Block(got[2]); result["tool_use_id"] != "c1" || result["content"] != "1 failed" ||
		result["is_error"] != true {
		t.Fatalf("third entry = %v, want the command's output, failed by its exit code", got[2])
	}
	edit := chattest.Block(got[3])
	if input, _ := edit["input"].(map[string]any); edit["name"] != "Edit" || input["file_path"] != "src/wallet.ts" ||
		input["old_string"] != "reduce(add)" || input["new_string"] != "reduce(add, 0)" {
		t.Fatalf("fourth entry = %v, want the replacement as an Edit", got[3])
	}
	if result := chattest.Block(got[4]); result["tool_use_id"] != "c2" || result["is_error"] == true {
		t.Fatalf("fifth entry = %v, want the edit's result, not failed", got[4])
	}
	if reply := chattest.Block(got[5]); reply["text"] != "Fixed: it had no initial value." {
		t.Fatalf("sixth entry = %v, want the reply", got[5])
	}
	time.Sleep(1500 * time.Millisecond)
	if n := len(sink.Entries()); n != 6 {
		t.Fatalf("%d entries, want the six of this session's conversation and nothing else", n)
	}
	if !sink.HistoryEnded() {
		t.Fatal("the history never said it ended")
	}
}

func resets(sink *chattest.Recorder) int {
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	n := 0
	for _, batch := range sink.Got {
		if batch.Reset {
			n++
		}
	}
	return n
}

// What Hermes writes while the chat is open arrives as it is written, after
// the history and without starting it over; a turn the person undoes (Hermes
// keeps the row, inactive) starts the history over without it. Before the
// first message there is no conversation at all, which the chat shows as an
// empty history. Regression: a chat frozen on what was there when it opened,
// or one still showing an undone turn.
func TestAHermesChatFollowsNewRowsAndStartsOverOnAnUndo(t *testing.T) {
	path, db := home(t)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}, sink)
	chattest.Eventually(t, "an empty history", sink.HistoryEnded)

	conversation(t, db, "s1", "cli", worktree, time.Now())
	message(t, db, "s1", "user", "What is in README.md?", nil)
	chattest.Eventually(t, "the prompt", func() bool { return len(sink.Entries()) == 1 })
	message(t, db, "s1", "assistant", "A title and an install line.", nil)
	chattest.Eventually(t, "the reply", func() bool { return len(sink.Entries()) == 2 })
	before := resets(sink)

	exec(t, db, `UPDATE messages SET active = 0 WHERE role = 'assistant'`)
	chattest.Eventually(t, "the undo", func() bool { return resets(sink) > before && len(sink.Entries()) == 1 })
	if text := chattest.Block(sink.Entries()[0])["text"]; text != "What is in README.md?" {
		t.Fatalf("after the undo the chat shows %v, want the prompt alone", text)
	}
}

// A conversation Hermes compacted carries on in a child row, and the chat
// reads it from its first row on, with the turn the child copied of its
// parent shown once; the compacted rows stay, as Hermes shows them. Regression:
// a chat that lost everything before a compaction, or showed a prompt twice.
func TestAHermesChatReadsACompactedConversationWhole(t *testing.T) {
	path, db := home(t)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	started := time.Now()
	conversation(t, db, "root", "cli", worktree, started)
	exec(t, db, `INSERT INTO messages (session_id, role, content, timestamp, active, compacted) VALUES ('root', 'user', 'Port the API', ?, 0, 1)`,
		float64(started.UnixMilli())/1000)
	exec(t, db, `INSERT INTO messages (session_id, role, content, timestamp) VALUES ('root', 'user', 'Now the tests', ?)`,
		float64(started.Add(time.Second).UnixMilli())/1000)
	exec(t, db, `UPDATE sessions SET ended_at = ?, end_reason = 'compression' WHERE id = 'root'`, float64(time.Now().Unix()))
	exec(t, db, `INSERT INTO sessions (id, source, cwd, started_at, parent_session_id) VALUES ('tip', 'cli', ?, ?, 'root')`,
		worktree, float64(started.Add(2*time.Second).UnixMilli())/1000)
	exec(t, db, `INSERT INTO messages (session_id, role, content, timestamp) VALUES ('tip', 'user', 'Now the tests', ?)`,
		float64(started.Add(time.Second).UnixMilli())/1000)
	message(t, db, "tip", "assistant", "Tests pass.", nil)

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}, sink)
	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 3 })
	got := sink.Entries()
	for i, want := range []string{"Port the API", "Now the tests", "Tests pass."} {
		if text := chattest.Block(got[i])["text"]; text != want {
			t.Fatalf("entry %d = %v, want %q", i, text, want)
		}
	}
}

// A reader with no browser attached (a bot, `opp`) reads the conversation a
// page at a time, each page's cursor where the next one starts, and a cursor
// from another conversation reads from the start. Regression: a bot told a
// Hermes session has no conversation.
func TestAHermesConversationReadsAPageAtATime(t *testing.T) {
	path, db := home(t)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	conversation(t, db, "s1", "cli", worktree, time.Now())
	for _, text := range []string{"one", "two", "three"} {
		message(t, db, "s1", "user", text, nil)
	}
	session := domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}
	reader := transcript.New(transcript.Options{HermesState: path})

	first, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 2})
	if err != nil || len(first.Entries) != 2 || first.AtEnd || first.Conversation == "" {
		t.Fatalf("first page = %+v, %v; want two entries and more to come", first, err)
	}
	rest, err := reader.ReadPage(session, app.TranscriptPageRequest{Conversation: first.Conversation, After: first.Next, Limit: 2})
	if err != nil || len(rest.Entries) != 1 || !rest.AtEnd || rest.Restarted {
		t.Fatalf("second page = %+v, %v; want the last entry", rest, err)
	}
	var entry map[string]any
	_ = json.Unmarshal([]byte(rest.Entries[0]), &entry)
	if text := chattest.Block(entry)["text"]; text != "three" {
		t.Fatalf("second page holds %v, want the third message", text)
	}
	stale, err := reader.ReadPage(session, app.TranscriptPageRequest{Conversation: "another", After: 2, Limit: 5})
	if err != nil || !stale.Restarted || len(stale.Entries) != 3 {
		t.Fatalf("a stale cursor read %+v, %v; want the whole conversation, restarted", stale, err)
	}
}

// said is what a page of entries says, in order.
func said(t *testing.T, page app.TranscriptPage) []string {
	t.Helper()
	var texts []string
	for _, raw := range page.Entries {
		var entry map[string]any
		if err := json.Unmarshal([]byte(raw), &entry); err != nil {
			t.Fatal(err)
		}
		if text, ok := entry["message"].(map[string]any)["content"].(string); ok {
			texts = append(texts, text)
			continue
		}
		for _, block := range chattest.Blocks(entry) {
			text, _ := block["text"].(string)
			texts = append(texts, text)
		}
	}
	return texts
}

// displayed is a Hermes home whose rows say how they are shown, with one
// conversation, "s1", in the session's worktree.
func displayed(t *testing.T) (*sql.DB, *transcript.Reader, domain.Session) {
	t.Helper()
	path, db := home(t)
	exec(t, db, `ALTER TABLE messages ADD COLUMN display_kind TEXT`)
	exec(t, db, `ALTER TABLE messages ADD COLUMN display_metadata TEXT`)
	worktree := t.TempDir()
	conversation(t, db, "s1", "cli", worktree, time.Now())
	return db, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: time.Now().Add(-time.Minute)}
}

// A turn stopped while Hermes was replying keeps what it had said, then reads
// as stopped, and a reader taking one entry at a time gets past it.
// Regression: the partial reply gone from the chat while the terminal shows it.
func TestAHermesReplyStoppedHalfwayKeepsWhatItSaid(t *testing.T) {
	db, reader, session := displayed(t)
	message(t, db, "s1", "user", "Explain the wallet", nil)
	message(t, db, "s1", "assistant", "The wallet adds", nil)
	exec(t, db, `UPDATE messages SET display_metadata = '{"interrupted": true}' WHERE role = 'assistant'`)
	message(t, db, "s1", "user", "Shorter", nil)

	want := []string{"Explain the wallet", "The wallet adds", "[Request interrupted by user]", "Shorter"}
	var got []string
	req := app.TranscriptPageRequest{Limit: 1}
	for range want {
		page, err := reader.ReadPage(session, req)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, said(t, page)...)
		if page.AtEnd {
			break
		}
		req.Conversation, req.After = page.Conversation, page.Next
	}
	if !slices.Equal(got, want) {
		t.Fatalf("read %q, want %q", got, want)
	}
}

// In the turn after a background result Hermes hides each reply until the
// turn ends, then shows it in place. A page stops before such a row, so its
// cursor still meets it, unless a later reply says that turn is over.
// Regression: a bot that never read the answer to its background task.
func TestAHermesPageWaitsForAReplyHeldBack(t *testing.T) {
	db, reader, session := displayed(t)
	message(t, db, "s1", "user", "Check it in the background", nil)
	message(t, db, "s1", "assistant", "It passes.", nil)
	exec(t, db, `UPDATE messages SET display_kind = 'hidden', display_metadata = '{"pending_silence_turn": "t1"}' WHERE role = 'assistant'`)

	read := func(req app.TranscriptPageRequest) app.TranscriptPage {
		t.Helper()
		page, err := reader.ReadPage(session, req)
		if err != nil {
			t.Fatal(err)
		}
		return page
	}
	first := read(app.TranscriptPageRequest{Limit: 10})
	if got := said(t, first); !slices.Equal(got, []string{"Check it in the background"}) || !first.AtEnd {
		t.Fatalf("while the reply is held: %q, at end %v; want the prompt alone, and nothing more yet", got, first.AtEnd)
	}
	next := app.TranscriptPageRequest{Conversation: first.Conversation, After: first.Next, Limit: 10}

	exec(t, db, `UPDATE messages SET display_kind = NULL, display_metadata = '{"settled_silence_turn": "t1"}' WHERE role = 'assistant'`)
	if got := said(t, read(next)); !slices.Equal(got, []string{"It passes."}) {
		t.Fatalf("once shown: %q, want the reply", got)
	}

	exec(t, db, `UPDATE messages SET display_kind = 'hidden', display_metadata = '{"pending_silence_turn": "t1"}' WHERE role = 'assistant'`)
	message(t, db, "s1", "user", "Still there?", nil)
	message(t, db, "s1", "assistant", "Yes.", nil)
	if got := said(t, read(next)); !slices.Equal(got, []string{"Still there?", "Yes."}) {
		t.Fatalf("after a hold left behind: %q, want the next turn", got)
	}
}

// A compaction while a reply is held writes its summary, and copies of the
// turn's earlier replies, after it: none is a later turn's. Regression: the page went past the held
// reply, and a bot never read it.
func TestAHermesPageWaitsForAHeldReplyThroughACompaction(t *testing.T) {
	db, reader, session := displayed(t)
	message(t, db, "s1", "user", "Check it in the background", nil)
	message(t, db, "s1", "assistant", "Started.", nil)
	message(t, db, "s1", "assistant", "It passes.", nil)
	exec(t, db, `UPDATE messages SET display_kind = 'hidden', display_metadata = '{"pending_silence_turn": "t1"}' WHERE content = 'It passes.'`)

	first, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 10})
	if err != nil {
		t.Fatal(err)
	}
	next := app.TranscriptPageRequest{Conversation: first.Conversation, After: first.Next, Limit: 10}

	exec(t, db, `UPDATE messages SET active = 0, compacted = 1`)
	exec(t, db, `ALTER TABLE messages ADD COLUMN _compressed_summary INTEGER`)
	message(t, db, "s1", "assistant", "What came before, in short", nil)
	exec(t, db, `UPDATE messages SET _compressed_summary = 1 WHERE content = 'What came before, in short'`)
	exec(t, db, `INSERT INTO messages (session_id, role, content, timestamp, display_kind, display_metadata, active, compacted)
		SELECT session_id, role, content, timestamp, display_kind, display_metadata, 1, 0 FROM messages WHERE role = 'assistant' ORDER BY id`)
	held, err := reader.ReadPage(session, next)
	if err != nil {
		t.Fatal(err)
	}
	if got := said(t, held); slices.Contains(got, "It passes.") {
		t.Fatalf("while the reply is held: %q, want it left out", got)
	}

	next.After = held.Next
	exec(t, db, `UPDATE messages SET display_kind = NULL, display_metadata = '{"settled_silence_turn": "t1"}' WHERE content = 'It passes.'`)
	settled, err := reader.ReadPage(session, next)
	if err != nil {
		t.Fatal(err)
	}
	if got := said(t, settled); !slices.Contains(got, "It passes.") {
		t.Fatalf("once shown: %q, want the reply", got)
	}
}

// Hermes' default compaction is in place: it archives the conversation's rows
// (`active = 0, compacted = 1`), then writes the turns it keeps again as live
// rows, a tool's reply rewritten to a stub under the same `message_uid`, and a
// micro-compaction joins turns into a row only the model reads. The chat shows
// each message once, as Hermes does. Regression: every kept turn of a
// compacted conversation shown twice, and joined prompts a third time.
func TestAHermesChatShowsACompactedInPlaceConversationOnce(t *testing.T) {
	path, db := home(t)
	exec(t, db, `ALTER TABLE messages ADD COLUMN message_uid TEXT`)
	exec(t, db, `ALTER TABLE messages ADD COLUMN display_metadata TEXT`)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	conversation(t, db, "s1", "cli", worktree, time.Now())
	at := float64(time.Now().UnixMilli()) / 1000
	row := func(role, content, callID, calls, uid, meta string, stamp float64, active, compacted int) {
		t.Helper()
		exec(t, db, `INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, message_uid, display_metadata,
			timestamp, active, compacted) VALUES ('s1', ?, ?, NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), ?, ?, ?)`,
			role, content, callID, calls, uid, meta, stamp, active, compacted)
	}
	calls, _ := json.Marshal([]any{call("c1", "terminal", map[string]any{"command": "go test ./..."})})
	// The rows before the compaction, archived.
	row("user", "Port the API", "", "", "u1", "", at, 0, 1)
	row("assistant", "", "", string(calls), "a1", "", at+1, 0, 1)
	row("tool", `{"output": "ok", "exit_code": 0}`, "c1", "", "t1", "", at+2, 0, 1)
	row("assistant", "Ported.", "", "", "a2", "", at+3, 0, 1)
	// What the compaction kept, written again as live rows.
	row("assistant", "", "", string(calls), "a1", "", at+1, 1, 0)
	row("tool", `{"output": "[pruned]"}`, "c1", "", "t1", "", at+2, 1, 0)
	row("assistant", "Ported.", "", "", "a2", "", at+3, 1, 0)
	// Two prompts after it, and the join only the model reads.
	row("user", "Now the docs", "", "", "u2", "", at+4, 1, 0)
	row("user", "and the changelog", "", "", "u3", "", at+5, 1, 0)
	row("user", "Now the docs\nand the changelog", "", "", "u4", `{"model_only": true}`, at+5, 1, 0)

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}, sink)
	chattest.Eventually(t, "the conversation", sink.HistoryEnded)
	var texts []string
	for _, entry := range sink.Entries() {
		for _, block := range chattest.Blocks(entry) {
			switch block["type"] {
			case "text":
				texts = append(texts, block["text"].(string))
			case "tool_use":
				texts = append(texts, "tool_use")
			case "tool_result":
				texts = append(texts, "tool_result")
			}
		}
	}
	want := []string{"Port the API", "tool_use", "tool_result", "Ported.", "Now the docs", "and the changelog"}
	if !slices.Equal(texts, want) {
		t.Fatalf("the chat shows %q, want %q", texts, want)
	}
}

// A host can run a Hermes from before the columns the reader knows were
// added: its conversation still reads as the chat. Regression: a Chat tab
// that waited forever on a database with no `transcript_revision`.
func TestAnOlderHermesDatabaseStillReadsAsTheChat(t *testing.T) {
	path, db := homeOf(t, `
CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT NOT NULL, parent_session_id TEXT,
    started_at REAL NOT NULL, ended_at REAL, end_reason TEXT, cwd TEXT);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL,
    content TEXT, tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL NOT NULL, reasoning TEXT,
    active INTEGER NOT NULL DEFAULT 1);`)
	worktree := t.TempDir()
	created := time.Now().Add(-time.Minute)
	conversation(t, db, "s1", "cli", worktree, time.Now())
	message(t, db, "s1", "user", "Fix the wallet test", nil)
	message(t, db, "s1", "assistant", "Fixed.", nil)

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created}, sink)
	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 2 })
	if text := chattest.Block(sink.Entries()[1])["text"]; text != "Fixed." {
		t.Fatalf("the reply reads %v, want Fixed.", text)
	}
}

// A conversation Hermes 1.0.6 wrote (testdata, the rows of its database, its
// paths scrubbed), its model a stand-in: a command that failed, a read, an
// edit, a new file, a search, a question, a command the person allowed, one
// they stopped, one they denied and a subagent. The chat it reads as is saved
// beside it. Regression: the chat of today's Hermes empty, its rows no longer
// `cli`, or a subagent's report shown as the person's words.
func TestASavedHermesConversationReadsAsItsSavedChat(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "conversation.json"))
	if err != nil {
		t.Fatal(err)
	}
	var saved struct{ Sessions, Messages []map[string]any }
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatal(err)
	}
	path, db := homeOf(t, `
CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT NOT NULL, created_source TEXT, parent_session_id TEXT,
    started_at REAL NOT NULL, ended_at REAL, end_reason TEXT, cwd TEXT, transcript_revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL,
    content TEXT, tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL NOT NULL, reasoning TEXT,
    active INTEGER NOT NULL DEFAULT 1, compacted INTEGER NOT NULL DEFAULT 0, display_kind TEXT, display_metadata TEXT,
    message_uid TEXT);`)
	insert := func(table string, rows []map[string]any) {
		for _, row := range rows {
			names := slices.Sorted(maps.Keys(row))
			values := make([]any, len(names))
			for i, name := range names {
				values[i] = row[name]
			}
			exec(t, db, `INSERT INTO `+table+` (`+strings.Join(names, ", ")+`) VALUES (?`+strings.Repeat(", ?", len(names)-1)+`)`, values...)
		}
	}
	insert("sessions", saved.Sessions)
	insert("messages", saved.Messages)
	started, _ := saved.Sessions[0]["started_at"].(float64)
	worktree, _ := saved.Sessions[0]["cwd"].(string)
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: time.UnixMilli(int64(started * 1000))}, sink)
	chattest.Eventually(t, "the conversation", sink.HistoryEnded)
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

// A turn stopped at its first call leaves the others unrun, and Hermes writes
// that in each one's place as plain text rather than JSON. Regression: a
// command that never ran drawn as one that worked.
func TestAHermesCallThatNeverRanReadsAsFailed(t *testing.T) {
	replies := map[string]bool{
		"[Tool execution skipped — terminal was not started. Explicit stop requested]":             true,
		"[Tool execution cancelled — write_file was skipped. Explicit stop requested]":             true,
		"[Tool execution interrupted — terminal was already running, so its effects are unknown.]": true,
		"Error executing tool 'terminal': timed out after 60.0s":                                   true,
		"Error executing terminal: no such container":                                              true,
		"The log says [Tool execution skipped once.":                                               false,
	}
	for text, want := range replies {
		db, reader, session := displayed(t)
		message(t, db, "s1", "assistant", "", map[string]any{
			"tool_calls": []any{call("c1", "terminal", map[string]any{"command": "touch never.txt"})},
		})
		message(t, db, "s1", "tool", text, map[string]any{"tool_call_id": "c1"})
		page, err := reader.ReadPage(session, app.TranscriptPageRequest{Limit: 10})
		if err != nil {
			t.Fatal(err)
		}
		if len(page.Entries) != 2 {
			t.Fatalf("%q: read %d entries, want the call and its reply", text, len(page.Entries))
		}
		if got := strings.Contains(page.Entries[1], `"is_error":true`); got != want {
			t.Errorf("%q: failed = %v, want %v", text, got, want)
		}
	}
}

// A chat of Hermes' goes tail first. What breaks this: a page's place counted
// from the copies a compaction makes too, which the chat shows once.
func TestAHermesChatGoesTailFirst(t *testing.T) {
	path, db := home(t)
	worktree, created := t.TempDir(), time.Now().Add(-time.Minute)
	conversation(t, db, "long", "cli", worktree, created.Add(time.Second))
	for i := range 100 {
		message(t, db, "long", "user", "Fix the wallet test", nil)
		message(t, db, "long", "assistant", "", map[string]any{
			"tool_calls": []any{call("c"+strconv.Itoa(i), "terminal", map[string]any{"command": "pnpm test"})},
		})
		message(t, db, "long", "tool", `{"output": "1 failed", "exit_code": 1}`, map[string]any{"tool_call_id": "c" + strconv.Itoa(i)})
		message(t, db, "long", "assistant", "Fixed.", nil)
	}
	exec(t, db, `UPDATE sessions SET end_reason = 'compression' WHERE id = 'long'`)
	conversation(t, db, "tip", "cli", worktree, created.Add(2*time.Second))
	exec(t, db, `UPDATE sessions SET parent_session_id = 'long' WHERE id = 'tip'`)
	exec(t, db, `INSERT INTO messages (session_id, role, content, tool_calls, tool_call_id, timestamp)
		SELECT 'tip', role, content, tool_calls, tool_call_id, timestamp FROM messages WHERE id > 380 ORDER BY id`)
	message(t, db, "tip", "user", "And now?", nil)
	message(t, db, "tip", "assistant", "Nothing left.", nil)
	chattest.TailFirst(t, transcript.New(transcript.Options{HermesState: path}),
		domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created})
}

// What breaks this: the first read of a conversation failing, its database
// being busy, and the one that succeeds after it sending the whole history.
func TestAHermesChatWhoseFirstReadFailsStillGoesTailFirst(t *testing.T) {
	path, db := home(t)
	worktree, created := t.TempDir(), time.Now().Add(-time.Minute)
	conversation(t, db, "long", "cli", worktree, created.Add(time.Second))
	for i := range 100 {
		message(t, db, "long", "user", "Fix test "+strconv.Itoa(i), nil)
		message(t, db, "long", "assistant", "Fixed "+strconv.Itoa(i), nil)
	}
	exec(t, db, `ALTER TABLE messages RENAME TO busy`)
	sink, older := &chattest.Recorder{}, make(chan int64, 1)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = transcript.New(transcript.Options{HermesState: path}).Follow(ctx,
			domain.Session{Agent: domain.AgentHermes, Worktree: worktree, Created: created},
			chattest.EntryMax, 256, app.ChatAsks{Older: older}, sink.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
	chattest.Eventually(t, "a first word", func() bool {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return len(sink.Got) > 0
	})
	exec(t, db, `ALTER TABLE busy RENAME TO messages`)
	chattest.Eventually(t, "the history", func() bool { return len(sink.Entries()) > 0 && sink.HistoryEnded() })
	if got := len(sink.Entries()); got != 80 {
		t.Fatalf("the attach sent %d entries, want the last forty turns' 80", got)
	}
	// The console asks for older turns from where the last reset says the tail starts.
	batches := func() []app.ChatBatch {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return slices.Clone(sink.Got)
	}
	var before int64
	for _, batch := range batches() {
		if batch.Reset {
			before = batch.Before
		}
	}
	if before != 120 {
		t.Fatalf("the tail starts at %d, want 120", before)
	}
	older <- before
	chattest.Eventually(t, "the page before", func() bool {
		all := batches()
		return all[len(all)-1].Older == app.HistoryEnd && all[len(all)-1].Before == 40
	})
}
