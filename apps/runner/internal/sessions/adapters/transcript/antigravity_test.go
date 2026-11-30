package transcript_test

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func writeAgyTranscript(t *testing.T, home, id, body string, at time.Time) string {
	t.Helper()
	path := filepath.Join(home, "brain", id, ".system_generated", "logs", "transcript_full.jsonl")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, at, at); err != nil {
		t.Fatal(err)
	}
	return path
}

func writeAgyLastConversations(t *testing.T, home string, mapping map[string]string) {
	t.Helper()
	path := filepath.Join(home, "cache", "last_conversations.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(mapping)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func writeAgyPNG(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := range 16 {
		for x := range 16 {
			img.Set(x, y, color.RGBA{R: 40, G: 120, B: 200, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
}

// A conversation in agy 1.5.20's `transcript_full.jsonl` shape (testdata/antigravity):
// wrapped user input, hidden system records, thinking + model + usage, tool
// calls (update_steps, run_command, read_file, edit_file, invoke_subagent)
// paired with their subsequent MODEL steps, a failed tool step, a checkpoint,
// and the final reply. Regression: an empty Chat tab on an Antigravity session,
// `<USER_REQUEST>` / `<ADDITIONAL_METADATA>` leaking into user bubbles, system
// messages drawn as user turns, or tool results unpaired with their calls.
func TestAnAntigravityConversationReadsAsTheChatsTranscript(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "antigravity", "transcript_full.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	writeAgyTranscript(t, home, "conv-1", string(sample), now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})

	sink := &batches{}
	followSession(t, transcript.Options{AntigravityHome: home},
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)

	// 10 visible entries: user, planner(3 calls), 3 results, planner(2 calls), 2 results, checkpoint, final reply.
	eventually(t, "the conversation", func() bool { return len(sink.entries()) == 10 })
	got := sink.entries()

	for _, entry := range got {
		if encoded, _ := json.Marshal(entry); strings.Contains(string(encoded), "SYSTEM_MESSAGE") {
			t.Fatalf("hidden SYSTEM_MESSAGE leaked into chat: %s", encoded)
		}
	}

	userBlocks := blocksOf(got[0])
	if len(userBlocks) != 1 || userBlocks[0]["text"] != "Fix the failing wallet test" {
		t.Fatalf("user message = %v, want unwrapped text only", userBlocks)
	}

	first := blocksOf(got[1])
	if len(first) != 4 || first[0]["type"] != "thinking" || first[1]["name"] != "TodoWrite" ||
		first[2]["name"] != "Bash" || first[3]["name"] != "Read" {
		t.Fatalf("first planner = %v, want thinking + TodoWrite + Bash + Read", first)
	}
	if msg, _ := got[1]["message"].(map[string]any); msg["model"] != "gemini-4-neon-high" {
		t.Fatalf("model = %v, want gemini-4-neon-high", msg["model"])
	}
	if msg, _ := got[1]["message"].(map[string]any); msg["usage"] == nil {
		t.Fatalf("expected token usage on planner response, got %v", msg)
	}
	if input, _ := first[2]["input"].(map[string]any); input["command"] != "pnpm test wallet" || input["description"] != "Run wallet tests" {
		t.Fatalf("bash input = %v", input)
	}
	if input, _ := first[1]["input"].(map[string]any); input["todos"] == nil {
		t.Fatalf("todo input = %v", input)
	}

	// Tool results pair in order with synthetic IDs, with Created At / Completed At headers stripped.
	todoRes := blockOf(got[2])
	if todoRes["tool_use_id"] != first[1]["id"] || todoRes["content"] != "OK" {
		t.Fatalf("todo result = %v, want id %v and cleaned content", todoRes, first[1]["id"])
	}
	bashRes := blockOf(got[3])
	if bashRes["tool_use_id"] != first[2]["id"] || !strings.HasPrefix(bashRes["content"].(string), "Command exited with code 1.") {
		t.Fatalf("bash result = %v", bashRes)
	}
	readRes := blockOf(got[4])
	if readRes["tool_use_id"] != first[3]["id"] || readRes["is_error"] != true {
		t.Fatalf("read error result = %v, want is_error=true", readRes)
	}

	second := blocksOf(got[5])
	if len(second) != 2 || second[0]["name"] != "Edit" || second[1]["name"] != "Task" {
		t.Fatalf("second planner = %v, want Edit + Task", second)
	}
	if input, _ := second[0]["input"].(map[string]any); input["file_path"] != "/home/dev/src/app/src/wallet.ts" ||
		input["old_string"] != "items.reduce((a, b) => a + b)" {
		t.Fatalf("edit input = %v", input)
	}
	if input, _ := second[1]["input"].(map[string]any); input["subagent_type"] != "research" || input["description"] != "Test Reviewer" {
		t.Fatalf("task input = %v", input)
	}

	if got[8]["isCompactSummary"] != true {
		t.Fatalf("checkpoint entry = %v, want isCompactSummary=true", got[8])
	}
	if reply := blockOf(got[9]); reply["text"] != "Fixed `sum` by passing an initial value of `0` to `reduce`." {
		t.Fatalf("final reply = %v", reply)
	}
}

// When `cache/last_conversations.json` has no entry yet, the runner falls back
// to `conversation_summaries.db` (read only), matching `workspace_uris`
// (including URL-encoded spaces) and ignoring subagents (`parent_conversation_id`
// / `nesting_depth`) and conversations from before the session started.
// Regression: a subagent or older session hijacking the chat view.
func TestAntigravityFallsBackToSummariesDBAndSkipsSubagents(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "my project")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	created := now.Add(-time.Minute)

	dbPath := filepath.Join(home, "conversation_summaries.db")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	_, err = db.Exec(`CREATE TABLE conversation_summaries (
		conversation_id text PRIMARY KEY,
		last_modified_time datetime NOT NULL,
		workspace_uris text NOT NULL,
		parent_conversation_id text NOT NULL DEFAULT '',
		nesting_depth integer NOT NULL DEFAULT 0
	)`)
	if err != nil {
		t.Fatal(err)
	}
	uri := (&url.URL{Scheme: "file", Path: filepath.ToSlash(worktree)}).String()
	urisJSON, _ := json.Marshal([]string{uri})

	// Older conversation (before session.Created), subagent conversation (newer),
	// and the session's own top-level conversation.
	writeAgyTranscript(t, home, "old-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"old"}`+"\n", created.Add(-time.Hour))
	writeAgyTranscript(t, home, "own-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"from summary db"}`+"\n", now)
	writeAgyTranscript(t, home, "sub-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"subagent prompt"}`+"\n", now.Add(time.Second))

	for _, row := range []struct {
		id, mod, parent string
		depth           int
	}{
		{"old-conv", "2026-11-30 18:00:00+00:00", "", 0},
		{"own-conv", "2026-11-30 19:07:00+00:00", "", 0},
		{"sub-conv", "2026-11-30 19:08:00+00:00", "own-conv", 1},
	} {
		if _, err := db.Exec(`INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?)`,
			row.id, row.mod, string(urisJSON), row.parent, row.depth); err != nil {
			t.Fatal(err)
		}
	}

	sink := &batches{}
	followSession(t, transcript.Options{AntigravityHome: home},
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: created}, sink)

	eventually(t, "fallback conversation", func() bool { return len(sink.entries()) == 1 })
	if got := blockOf(sink.entries()[0]); got["text"] != "from summary db" {
		t.Fatalf("got %v, want own-conv from summary db (never old-conv or sub-conv)", got)
	}
}

// A stale `last_conversations.json` entry from before the session started is
// ignored until a conversation written after `session.Created` exists, and a
// `/new` conversation updates `last_conversations.json` and resets the chat.
// Regression: a folder session showing a prior session's transcript or getting
// stuck on the old conversation after `/new`.
func TestAntigravitySkipsStaleAndFollowsNewConversation(t *testing.T) {
	home := t.TempDir()
	dir := filepath.Join(t.TempDir(), "repo")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	created := time.Now()
	writeAgyTranscript(t, home, "before-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"stale"}`+"\n", created.Add(-time.Hour))
	writeAgyLastConversations(t, home, map[string]string{dir: "before-conv"})

	sink := &batches{}
	followSession(t, transcript.Options{AntigravityHome: home},
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceFolder, Folder: dir, Created: created}, sink)

	time.Sleep(400 * time.Millisecond)
	if len(sink.entries()) != 0 {
		t.Fatalf("stale conversation before session.Created leaked into chat: %v", sink.entries())
	}

	writeAgyTranscript(t, home, "first-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"first turn"}`+"\n", created.Add(time.Second))
	writeAgyLastConversations(t, home, map[string]string{dir: "first-conv"})
	eventually(t, "first conversation", func() bool { return len(sink.entries()) == 1 })

	writeAgyTranscript(t, home, "second-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"after new"}`+"\n", created.Add(2*time.Second))
	writeAgyLastConversations(t, home, map[string]string{dir: "second-conv"})
	eventually(t, "switched conversation", func() bool {
		entries := sink.entries()
		return len(entries) == 1 && blockOf(entries[0])["text"] == "after new"
	})
}

// An omitted tool result step (e.g., cancelled or older agy error omission)
// never shifts tool-result pairing on the next planner turn, and media files
// are previewed only when they resolve inside Antigravity's home directory.
// Regression: shifted tool results after an interrupted turn, or reading files
// outside Antigravity's data dir via a crafted media URI.
func TestAntigravityResyncsPendingToolsAndConfinesImagePreviews(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	insideImg := filepath.Join(home, "brain", "conv-img", ".user_uploaded", "ok.png")
	outsideImg := filepath.Join(t.TempDir(), "secret.png")
	writeAgyPNG(t, insideImg)
	writeAgyPNG(t, outsideImg)

	lines := strings.Join([]string{
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"check pics","media":[{"mime_type":"image/png","uri":` + mustJSON(insideImg) + `},{"mime_type":"image/png","uri":` + mustJSON(outsideImg) + `}]}`,
		`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","tool_calls":[{"name":"read_file","args":{"Path":"a.txt"}}]}`,
		// Step 2 omitted (e.g. cancelled) — step 3 starts a new planner turn.
		`{"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","tool_calls":[{"name":"run_command","args":{"CommandLine":"echo ok"}}]}`,
		`{"step_index":4,"source":"MODEL","type":"GENERIC","status":"DONE","content":"ok"}`,
	}, "\n") + "\n"

	now := time.Now()
	writeAgyTranscript(t, home, "conv-img", lines, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-img"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	page, err := reader.ReadPage(
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)},
		app.TranscriptPageRequest{EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: 50},
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Entries) != 4 || !page.AtEnd {
		t.Fatalf("page entries = %d (atEnd=%v), want 4", len(page.Entries), page.AtEnd)
	}
	var userEntry, plannerEntry, resultEntry map[string]any
	_ = json.Unmarshal([]byte(page.Entries[0]), &userEntry)
	_ = json.Unmarshal([]byte(page.Entries[2]), &plannerEntry)
	_ = json.Unmarshal([]byte(page.Entries[3]), &resultEntry)

	uBlocks := blocksOf(userEntry)
	if len(uBlocks) != 3 || uBlocks[1]["source"] == nil || uBlocks[2]["source"] != nil {
		t.Fatalf("media blocks = %v, want preview for inside image and nil source for outside image", uBlocks)
	}
	pBlocks := blocksOf(plannerEntry)
	rBlock := blockOf(resultEntry)
	if rBlock["tool_use_id"] != pBlocks[0]["id"] {
		t.Fatalf("tool result paired with %v, want %v (step 3's call, not step 1's)", rBlock["tool_use_id"], pBlocks[0]["id"])
	}
}

func mustJSON(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}
