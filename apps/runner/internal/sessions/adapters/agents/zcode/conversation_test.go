package zcode_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/zcode"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// database is a ZCode database with the three tables the chat reads, laid out
// as ZCode 4.0.0 (CLI 0.18.0) writes them.
type database struct {
	path string
	db   *sql.DB
}

func newDatabase(t *testing.T) *database {
	t.Helper()
	return newDatabaseAt(t, filepath.Join(t.TempDir(), "db.sqlite"))
}

func newDatabaseAt(t *testing.T, path string) *database {
	t.Helper()
	// The chat may already be polling while ZCode creates its tables.
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(2000)&_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	for _, stmt := range []string{
		`CREATE TABLE session (id text primary key, project_id text not null, parent_id text, slug text not null, directory text not null, title text not null, version text not null, time_created integer not null, time_updated integer not null, time_archived integer, time_deleted integer)`,
		`CREATE TABLE message (id text primary key, session_id text not null, time_created integer not null, time_updated integer not null, data text not null, sequence integer)`,
		`CREATE TABLE part (id text primary key, message_id text not null, session_id text not null, time_created integer not null, time_updated integer not null, data text not null, sequence integer)`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	return &database{path: path, db: db}
}

func (z *database) exec(t *testing.T, stmt string, args ...any) {
	t.Helper()
	if _, err := z.db.Exec(stmt, args...); err != nil {
		t.Fatal(err)
	}
}

func (z *database) conversation(t *testing.T, id, directory string, updated int64) {
	t.Helper()
	z.exec(t, `INSERT INTO session (id, project_id, slug, directory, title, version, time_created, time_updated) VALUES (?, 'p', ?, ?, 't', '0.18.0', ?, ?)`,
		id, id, directory, updated, updated)
}

func (z *database) message(t *testing.T, session, id string, at int64, data string, parts ...string) {
	t.Helper()
	z.exec(t, `INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?)`, id, session, at, at, data)
	for i, part := range parts {
		z.exec(t, `INSERT INTO part (id, message_id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id+"-p"+string(rune('0'+i)), id, session, at, at, part, i)
	}
}

func follow(t *testing.T, db, directory string, created time.Time, sink *chattest.Recorder) {
	t.Helper()
	session := domain.Session{Agent: domain.AgentZCode, Place: domain.PlaceFolder, Folder: directory, Created: created}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = zcode.Conversations{Database: db}.Follow(ctx, session, 64<<10, 256, app.ChatAsks{}, sink.Emit)
	}()
	t.Cleanup(func() { cancel(); <-done })
}

// A ZCode conversation reaches the chat as the transcript it already draws:
// the person's words, ZCode's reply, and a tool call with its result, read
// from ZCode's database in OpenCode's shapes. The messages ZCode writes for
// the model alone (its environment, the date) never show.
// Regression: ZCode's reminders shown as if the person had typed them, a
// tool call missing, or a conversation in another folder taken for the
// session's.
func TestAZCodeConversationReadsAsTheChatsTranscript(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_other", t.TempDir(), start.UnixMilli()+50)
	z.message(t, "sess_other", "msg_x", start.UnixMilli()+50, `{"role":"user","time":{"created":1}}`, `{"type":"text","text":"not this one"}`)

	z.conversation(t, "sess_mine", dir, start.UnixMilli()+10)
	z.message(t, "sess_mine", "msg_a", start.UnixMilli()+1,
		`{"role":"user","time":{"created":1795000000001},"agent":"zcode-agent"}`,
		`{"type":"text","text":"Create HELLO.md","time":{"start":1795000000001,"end":1795000000001}}`)
	z.message(t, "sess_mine", "msg_b", start.UnixMilli()+2,
		`{"role":"user","time":{"created":1795000000002},"metadata":{"source":"date","visibility":"model-only"},"semantics":{"uiVisibility":"hidden"}}`,
		`{"type":"text","text":"Today's date is 2026-11-23.","synthetic":true}`)
	z.message(t, "sess_mine", "msg_c", start.UnixMilli()+3,
		`{"role":"assistant","time":{"created":1795000000003,"completed":1795000000009},"modelId":"glm-5.3","providerId":"zai"}`,
		`{"type":"step-start"}`,
		`{"type":"tool","callID":"call_1","tool":"Write","state":{"status":"completed","input":{"file_path":"/w/HELLO.md","content":"hi"},"output":"Wrote 1 line","title":"Write","metadata":{},"time":{"start":1795000000004,"end":1795000000005}}}`,
		`{"type":"text","text":"Done.","time":{"start":1795000000006,"end":1795000000008}}`,
		`{"type":"step-finish","reason":"stop"}`)

	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)

	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 4 })
	got := sink.Entries()
	if block := chattest.Block(got[0]); got[0]["type"] != "user" || block["text"] != "Create HELLO.md" {
		t.Fatalf("first entry = %v, want the person's words", got[0])
	}
	if block := chattest.Block(got[1]); block["type"] != "tool_use" || block["name"] != "Write" {
		t.Fatalf("second entry = %v, want the Write call", got[1])
	}
	if block := chattest.Block(got[2]); block["type"] != "tool_result" || block["content"] != "Wrote 1 line" {
		t.Fatalf("third entry = %v, want the Write result", got[2])
	}
	if block := chattest.Block(got[3]); block["text"] != "Done." {
		t.Fatalf("fourth entry = %v, want the reply", got[3])
	}

	// A reply written later arrives on the next read.
	z.message(t, "sess_mine", "msg_d", start.UnixMilli()+20,
		`{"role":"assistant","time":{"created":1795000000020,"completed":1795000000021},"modelId":"glm-5.3"}`,
		`{"type":"text","text":"Anything else?","time":{"start":1795000000020,"end":1795000000021}}`)
	z.exec(t, `UPDATE session SET time_updated = ? WHERE id = 'sess_mine'`, start.UnixMilli()+21)
	chattest.Eventually(t, "the later reply", func() bool { return lastText(sink) == "Anything else?" })
}

// What breaks this: a question answered with the keys of another agent's picker,
// or one that takes several answers shown as taking one.
func TestAZCodeQuestionNamesItsOwnPicker(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+10)
	z.message(t, "sess_mine", "msg_a", start.UnixMilli()+1,
		`{"role":"assistant","time":{"created":1795000000003,"completed":1795000000009},"modelId":"glm-5.4"}`,
		`{"type":"tool","callID":"call_1","tool":"AskUserQuestion","state":{"status":"completed","input":{"questions":[{"question":"Which checks?","header":"Checks","multiSelect":true,"options":[{"label":"Lint","description":"Biome"},{"label":"Types","description":"tsc"}]}]},"output":"User has answered your questions: \"Which checks?\"=\"Lint, Types\".","metadata":{},"time":{"start":1795000000004,"end":1795000000005}}}`)

	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)
	chattest.Eventually(t, "the question and its answer", func() bool { return len(sink.Entries()) == 2 })
	question := chattest.Block(sink.Entries()[0])
	input, _ := question["input"].(map[string]any)
	asked, _ := input["questions"].([]any)
	if question["name"] != "AskUserQuestion" || input["dialog"] != "zcode" || len(asked) != 1 {
		t.Fatalf("the question = %v, want one for ZCode's own picker", question)
	}
	if one, _ := asked[0].(map[string]any); one["multiSelect"] != true {
		t.Fatalf("the question = %v, want one that takes several answers", one)
	}
	if answer, _ := chattest.Block(sink.Entries()[1])["content"].(string); !strings.Contains(answer, `"Which checks?"="Lint, Types"`) {
		t.Fatalf("the answer = %q, want the pair the console reads", answer)
	}
}

// A session whose ZCode has not written its database yet waits for it, and
// its conversation appears once ZCode makes it.
// Regression: a missing database read as a broken chat that never recovers.
func TestTheChatWaitsForZCodesFirstConversation(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(t.TempDir(), "db.sqlite")
	sink := &chattest.Recorder{}
	start := time.UnixMilli(1_795_000_000_000)
	follow(t, path, dir, start, sink)

	z := newDatabaseAt(t, path)
	z.conversation(t, "sess_new", dir, start.UnixMilli()+5)
	z.message(t, "sess_new", "msg_a", start.UnixMilli()+5, `{"role":"user","time":{"created":1795000000005}}`, `{"type":"text","text":"hello"}`)

	chattest.Eventually(t, "the first conversation", func() bool { return lastText(sink) == "hello" })
}

// A burst of turns after the chat opened all arrive. ZCode writes several
// model-only messages per turn, so a window of its last rows holds few the
// person sees; the window counts only those, or a short one is taken for
// the whole conversation and what fell outside it is never sent.
// Regression: twenty-five turns written between two reads, most of them lost.
func TestABurstOfZCodeTurnsArrivesWhole(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+1)
	z.message(t, "sess_mine", "msg_000", start.UnixMilli()+1, `{"role":"user","time":{"created":1795000000001}}`, `{"type":"text","text":"turn 0"}`)
	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)
	chattest.Eventually(t, "the first turn", func() bool { return lastText(sink) == "turn 0" })

	tx, err := z.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	at := start.UnixMilli() + 100
	for turn := 1; turn <= 25; turn++ {
		for hidden := 0; hidden < 6; hidden++ {
			at++
			id := fmt.Sprintf("msg_%03d_h%d", turn, hidden)
			mustExec(t, tx, `INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, 'sess_mine', ?, ?, ?)`,
				id, at, at, `{"role":"user","time":{"created":1},"metadata":{"visibility":"model-only"},"semantics":{"uiVisibility":"hidden"}}`)
			mustExec(t, tx, `INSERT INTO part (id, message_id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, 'sess_mine', ?, ?, ?, 0)`,
				id+"-p", id, at, at, `{"type":"text","text":"reminder","synthetic":true}`)
		}
		at++
		id := fmt.Sprintf("msg_%03d_v", turn)
		mustExec(t, tx, `INSERT INTO message (id, session_id, time_created, time_updated, data) VALUES (?, 'sess_mine', ?, ?, ?)`,
			id, at, at, fmt.Sprintf(`{"role":"user","time":{"created":%d}}`, at))
		mustExec(t, tx, `INSERT INTO part (id, message_id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, 'sess_mine', ?, ?, ?, 0)`,
			id+"-p", id, at, at, fmt.Sprintf(`{"type":"text","text":"turn %d"}`, turn))
	}
	mustExec(t, tx, `UPDATE session SET time_updated = ? WHERE id = 'sess_mine'`, at)
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}

	chattest.Eventually(t, "every turn", func() bool { return lastText(sink) == "turn 25" })
	seen := map[string]bool{}
	for _, entry := range sink.Entries() {
		if text, _ := chattest.Block(entry)["text"].(string); text != "" {
			seen[text] = true
		}
	}
	for turn := 0; turn <= 25; turn++ {
		if want := fmt.Sprintf("turn %d", turn); !seen[want] {
			t.Errorf("%q never reached the chat", want)
		}
	}
	if seen["reminder"] {
		t.Error("a model-only reminder reached the chat")
	}
}

// A reply the person stopped says so, as the other agents' do, and a row that
// is no JSON loses its own part alone. Regression: the stop was drawn as an
// error of the model adapter, and one such row emptied the whole chat.
func TestAStoppedZCodeReplyReadsAsInterrupted(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+1)
	z.message(t, "sess_mine", "msg_a", start.UnixMilli()+1,
		`{"role":"assistant","time":{"created":1795000000001,"completed":1795000000009},"error":{"name":"AiSdkModelAdapterError","data":{"message":"Model request was cancelled.","code":"model_request_cancelled"}},"modelId":"glm-5.3"}`,
		`{"type":`,
		`{"type":"text","text":"A wallet adds up"}`)
	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)

	chattest.Eventually(t, "the stopped reply", func() bool { return len(sink.Entries()) == 2 })
	got := sink.Entries()
	if text := chattest.Block(got[0])["text"]; text != "A wallet adds up" {
		t.Errorf("first entry = %v, want what the reply had said", got[0])
	}
	if message, _ := got[1]["message"].(map[string]any); message["content"] != chat.Interrupted {
		t.Errorf("last entry = %v, want the stop", got[1])
	}
}

// What breaks this: a failed turn headed with the name of a library of ZCode's.
func TestAFailedZCodeTurnSaysWhy(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+1)
	z.message(t, "sess_mine", "msg_a", start.UnixMilli()+1,
		`{"role":"assistant","time":{"created":1795000000001,"completed":1795000000009},"error":{"name":"AiSdkModelAdapterError","data":{"message":"Provider rejected the model request.","code":"invalid_model_request"}},"modelId":"glm-5.4"}`)
	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)
	chattest.Eventually(t, "the failure", func() bool { return len(sink.Entries()) == 1 })
	if want := "**Error**: Provider rejected the model request."; lastText(sink) != want {
		t.Fatalf("the turn says %q, want %q", lastText(sink), want)
	}
}

// What breaks this: a command stopped halfway leaving the chat at work for
// good, every message written after it held.
func TestAZCodeTurnStoppedAtACallReadsAsInterrupted(t *testing.T) {
	z := newDatabase(t)
	dir := t.TempDir()
	start := time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+1)
	z.message(t, "sess_mine", "msg_a", start.UnixMilli()+1,
		`{"role":"assistant","time":{"created":1795000000001,"completed":1795000000002},"finish":"tool-calls","modelId":"glm-5.4"}`,
		`{"type":"text","text":"It went on to another."}`)
	z.message(t, "sess_mine", "msg_b", start.UnixMilli()+3,
		`{"role":"assistant","time":{"created":1795000000003,"completed":1795000000009},"finish":"tool-calls","modelId":"glm-5.4"}`,
		`{"type":"tool","callID":"call_1","tool":"Bash","state":{"status":"error","input":{"command":"sleep 20"},"error":"Bash was cancelled","time":{"start":1795000000004,"end":1795000000009}}}`)
	z.message(t, "sess_mine", "msg_c", start.UnixMilli()+10,
		`{"role":"user","time":{"created":1795000000010},"metadata":{"source":"interrupt_marker","visibility":"model-only"},"semantics":{"uiVisibility":"hidden"}}`,
		`{"type":"text","text":"[Request interrupted by user for tool use]","synthetic":true}`)
	z.message(t, "sess_mine", "msg_d", start.UnixMilli()+20,
		`{"role":"user","time":{"created":1795000000020}}`, `{"type":"text","text":"Another way, then"}`)
	// Another session's stop, in the one database they share.
	z.conversation(t, "sess_other", t.TempDir(), start.UnixMilli()+1)
	z.message(t, "sess_other", "msg_x", start.UnixMilli()+2,
		`{"role":"user","time":{"created":1795000000002},"metadata":{"source":"interrupt_marker"}}`,
		`{"type":"text","text":"[Request interrupted by user]","synthetic":true}`)
	sink := &chattest.Recorder{}
	follow(t, z.path, dir, start, sink)

	chattest.Eventually(t, "the turn after it", func() bool { return lastText(sink) == "Another way, then" })
	var stops []int
	for n, entry := range sink.Entries() {
		if message, _ := entry["message"].(map[string]any); message["content"] == chat.Interrupted {
			stops = append(stops, n)
		}
	}
	if got := len(sink.Entries()); got != 5 || !slices.Equal(stops, []int{3}) {
		t.Fatalf("%d entries, stopped at %v, want five with the one stop after its call: %v", got, stops, sink.Entries())
	}
}

func mustExec(t *testing.T, tx *sql.Tx, stmt string, args ...any) {
	t.Helper()
	if _, err := tx.Exec(stmt, args...); err != nil {
		t.Fatal(err)
	}
}

// lastText is the text of the chat's last entry, or "".
func lastText(sink *chattest.Recorder) string {
	got := sink.Entries()
	if len(got) == 0 {
		return ""
	}
	text, _ := chattest.Block(got[len(got)-1])["text"].(string)
	return text
}

// A conversation ZCode 0.18.4 wrote (testdata, the rows of its database, its
// paths scrubbed and what it tells the model alone cut to a line), its model a
// stand-in: a command that failed, a read, an edit and a new file the person
// allowed, a plan, a subagent, a question, a command stopped, one refused and
// a question declined. The chat it reads as is saved beside it. Regression: a
// change to the reader, or a new version of ZCode, that loses one of them.
func TestASavedZCodeConversationReadsAsItsSavedChat(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "conversation.json"))
	if err != nil {
		t.Fatal(err)
	}
	type row struct {
		ID        string          `json:"id"`
		ParentID  *string         `json:"parent_id"`
		SessionID string          `json:"session_id"`
		MessageID string          `json:"message_id"`
		Directory string          `json:"directory"`
		Created   int64           `json:"time_created"`
		Updated   int64           `json:"time_updated"`
		Data      json.RawMessage `json:"data"`
		Sequence  *int            `json:"sequence"`
	}
	var saved struct{ Sessions, Messages, Parts []row }
	if err := json.Unmarshal(raw, &saved); err != nil {
		t.Fatal(err)
	}
	z := newDatabase(t)
	for _, r := range saved.Sessions {
		z.exec(t, `INSERT INTO session (id, parent_id, project_id, slug, directory, title, version, time_created, time_updated) VALUES (?, ?, 'p', ?, ?, 't', '0.18.4', ?, ?)`,
			r.ID, r.ParentID, r.ID, r.Directory, r.Created, r.Updated)
	}
	for _, r := range saved.Messages {
		z.exec(t, `INSERT INTO message (id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, ?, ?, ?, ?)`,
			r.ID, r.SessionID, r.Created, r.Created, string(r.Data), r.Sequence)
	}
	for _, r := range saved.Parts {
		z.exec(t, `INSERT INTO part (id, message_id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			r.ID, r.MessageID, r.SessionID, r.Created, r.Created, string(r.Data), r.Sequence)
	}
	sink := &chattest.Recorder{}
	follow(t, z.path, saved.Sessions[0].Directory, time.UnixMilli(saved.Sessions[0].Created), sink)
	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) > 0 })
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

// A chat of ZCode's goes tail first. What breaks this: a page's place counted
// from the messages ZCode writes for the model alone too, which the reads
// leave out.
func TestAZCodeChatGoesTailFirst(t *testing.T) {
	z, dir, start := newDatabase(t), t.TempDir(), time.UnixMilli(1_795_000_000_000)
	z.conversation(t, "sess_mine", dir, start.UnixMilli()+1)
	for i := range int64(100) {
		at := start.UnixMilli() + 10*i
		z.message(t, "sess_mine", fmt.Sprintf("msg_%03da", i), at,
			`{"role":"user","time":{"created":1795000000001}}`, fmt.Sprintf(`{"type":"text","text":"turn %d"}`, i))
		z.message(t, "sess_mine", fmt.Sprintf("msg_%03db", i), at+1,
			`{"role":"user","time":{"created":1795000000002},"metadata":{"visibility":"model-only"}}`, `{"type":"text","text":"the date"}`)
		z.message(t, "sess_mine", fmt.Sprintf("msg_%03dc", i), at+2,
			`{"role":"assistant","time":{"created":1795000000003,"completed":1795000000009},"modelId":"glm-5.3"}`,
			`{"type":"text","text":"Done.","time":{"start":1795000000006,"end":1795000000008}}`)
	}
	chattest.TailFirst(t, zcode.Conversations{Database: z.path},
		domain.Session{Agent: domain.AgentZCode, Place: domain.PlaceFolder, Folder: dir, Created: start})
}
