package antigravity_test

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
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

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func writeAgyTranscript(t *testing.T, home, id, body string, at time.Time) {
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

// A conversation in agy 1.5.20's `transcript_full.jsonl` shape (testdata/agy-1.5.20.jsonl):
// wrapped user input, hidden system records, thinking + model + usage, tool
// calls (update_steps, run_command, read_file, edit_file, invoke_subagent)
// paired with their subsequent MODEL steps, a failed tool step, a checkpoint,
// and the final reply. Regression: an empty Chat tab on an Antigravity session,
// `<USER_REQUEST>` / `<ADDITIONAL_METADATA>` leaking into user bubbles, system
// messages drawn as user turns, or tool results unpaired with their calls.
func TestAnAntigravityConversationReadsAsTheChatsTranscript(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "agy-1.5.20.jsonl"))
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

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)

	// 10 visible entries: user, planner(3 calls), 3 results, planner(2 calls), 2 results, checkpoint, final reply.
	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 10 })
	got := sink.Entries()

	for _, entry := range got {
		if encoded, _ := json.Marshal(entry); strings.Contains(string(encoded), "SYSTEM_MESSAGE") {
			t.Fatalf("hidden SYSTEM_MESSAGE leaked into chat: %s", encoded)
		}
	}

	userBlocks := chattest.Blocks(got[0])
	if len(userBlocks) != 1 || userBlocks[0]["text"] != "Fix the failing wallet test" {
		t.Fatalf("user message = %v, want unwrapped text only", userBlocks)
	}

	first := chattest.Blocks(got[1])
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
	todoRes := chattest.Block(got[2])
	if todoRes["tool_use_id"] != first[1]["id"] || todoRes["content"] != "OK" {
		t.Fatalf("todo result = %v, want id %v and cleaned content", todoRes, first[1]["id"])
	}
	bashRes := chattest.Block(got[3])
	if bashRes["tool_use_id"] != first[2]["id"] || !strings.HasPrefix(bashRes["content"].(string), "Command exited with code 1.") {
		t.Fatalf("bash result = %v", bashRes)
	}
	readRes := chattest.Block(got[4])
	if readRes["tool_use_id"] != first[3]["id"] || readRes["is_error"] != true {
		t.Fatalf("read error result = %v, want is_error=true", readRes)
	}

	second := chattest.Blocks(got[5])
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
	if reply := chattest.Block(got[9]); reply["text"] != "Fixed `sum` by passing an initial value of `0` to `reduce`." {
		t.Fatalf("final reply = %v", reply)
	}
}

// When `cache/last_conversations.json` has no entry yet, the runner falls back
// to `conversation_summaries.db` (read only), matching `workspace_uris`
// (including URL-encoded spaces) and ignoring subagents (`parent_conversation_id`
// / `nesting_depth`) and conversations from before the session started. The
// subagent still shows, as a sidechain of the conversation it was spawned from.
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

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: created}, sink)

	// The main thread is every entry that is neither a subagent's card nor one
	// of its lines.
	mainThread := func() []map[string]any {
		var out []map[string]any
		for _, entry := range sink.Entries() {
			if entry["type"] != chat.SubagentEntryType && entry["isSidechain"] != true {
				out = append(out, entry)
			}
		}
		return out
	}
	chattest.Eventually(t, "fallback conversation and its subagent", func() bool {
		_, lines := chattest.Subagents(sink)
		return len(mainThread()) == 1 && len(lines["sub-conv"]) == 1
	})
	if got := chattest.Block(mainThread()[0]); got["text"] != "from summary db" {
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

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceFolder, Folder: dir, Created: created}, sink)

	time.Sleep(400 * time.Millisecond)
	if len(sink.Entries()) != 0 {
		t.Fatalf("stale conversation before session.Created leaked into chat: %v", sink.Entries())
	}

	writeAgyTranscript(t, home, "first-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"first turn"}`+"\n", created.Add(time.Second))
	writeAgyLastConversations(t, home, map[string]string{dir: "first-conv"})
	chattest.Eventually(t, "first conversation", func() bool { return len(sink.Entries()) == 1 })

	writeAgyTranscript(t, home, "second-conv", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"after new"}`+"\n", created.Add(2*time.Second))
	writeAgyLastConversations(t, home, map[string]string{dir: "second-conv"})
	chattest.Eventually(t, "switched conversation", func() bool {
		entries := sink.Entries()
		return len(entries) == 1 && chattest.Block(entries[0])["text"] == "after new"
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

	uBlocks := chattest.Blocks(userEntry)
	if len(uBlocks) != 3 || uBlocks[1]["source"] == nil || uBlocks[2]["source"] != nil {
		t.Fatalf("media blocks = %v, want preview for inside image and nil source for outside image", uBlocks)
	}
	pBlocks := chattest.Blocks(plannerEntry)
	rBlock := chattest.Block(resultEntry)
	if rBlock["tool_use_id"] != pBlocks[0]["id"] {
		t.Fatalf("tool result paired with %v, want %v (step 3's call, not step 1's)", rBlock["tool_use_id"], pBlocks[0]["id"])
	}
}

func mustJSON(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// Paginated ReadPage (`After > 0`) starts with a fresh transcriber mid-turn and
// must still emit remaining tool results from that turn instead of dropping them.
// Regression: a bot or `opp` reading page 2 of a multi-tool Antigravity turn
// losing every tool result until the next planner response.
func TestAntigravityReadPageKeepsToolResultsAcrossPageBoundary(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	lines := strings.Join([]string{
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":"<USER_REQUEST>\nrun two commands\n</USER_REQUEST>"}`,
		`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","tool_calls":[{"name":"run_command","args":{"CommandLine":"echo one"}},{"name":"run_command","args":{"CommandLine":"echo two"}}]}`,
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","content":"one"}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","content":"two"}`,
		`{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","content":"all done"}`,
	}, "\n") + "\n"
	now := time.Now()
	writeAgyTranscript(t, home, "conv-page", lines, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-page"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	session := domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}

	page1, err := reader.ReadPage(session, app.TranscriptPageRequest{EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(page1.Entries) != 2 || page1.AtEnd {
		t.Fatalf("page1 = %d entries (atEnd=%v), want 2 and !atEnd", len(page1.Entries), page1.AtEnd)
	}

	page2, err := reader.ReadPage(session, app.TranscriptPageRequest{
		Conversation: page1.Conversation, After: page1.Next,
		EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: 10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(page2.Entries) != 3 || !page2.AtEnd || page2.Dropped != 0 {
		t.Fatalf("page2 = %d entries (atEnd=%v, dropped=%d), want 3 entries (both tool results + final reply)", len(page2.Entries), page2.AtEnd, page2.Dropped)
	}
	var r1, r2 map[string]any
	_ = json.Unmarshal([]byte(page2.Entries[0]), &r1)
	_ = json.Unmarshal([]byte(page2.Entries[1]), &r2)
	if chattest.Block(r1)["content"] != "one" || chattest.Block(r2)["content"] != "two" {
		t.Fatalf("page2 tool results = %v, %v; want 'one' and 'two'", r1, r2)
	}
}

// A planner turn with many parallel tool calls whose combined JSON exceeds
// EntryMax splits across multiple assistant entries (keeping token usage on the
// first chunk only) instead of dropping the whole turn, and tool results stay
// paired to each emitted call ID. Regression: losing an entire parallel-edit
// turn over 64 KB with Dropped=0.
func TestAntigravitySplitsOversizedParallelPlannerTurn(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	big := strings.Repeat("x", 1200)
	step := map[string]any{
		"step_index": 1, "source": "MODEL", "type": "PLANNER_RESPONSE",
		"model": "gemini-4-neon-high", "input_tokens": 500, "output_tokens": 100,
		"thinking": "Applying three edits in parallel.",
		"tool_calls": []map[string]any{
			{"name": "edit_file", "args": map[string]any{"Path": "a.go", "Target": big, "Replacement": big}},
			{"name": "edit_file", "args": map[string]any{"Path": "b.go", "Target": big, "Replacement": big}},
			{"name": "edit_file", "args": map[string]any{"Path": "c.go", "Target": big, "Replacement": big}},
		},
	}
	stepJSON, _ := json.Marshal(step)
	lines := strings.Join([]string{
		string(stepJSON),
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","content":"ok a"}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","content":"ok b"}`,
		`{"step_index":4,"source":"MODEL","type":"GENERIC","status":"DONE","content":"ok c"}`,
	}, "\n") + "\n"
	now := time.Now()
	writeAgyTranscript(t, home, "conv-big", lines, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-big"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	page, err := reader.ReadPage(
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)},
		// 4 KB cap forces the 3 × ~2.4 KB edit calls to split into multiple assistant entries.
		app.TranscriptPageRequest{EntryMax: 4 << 10, BytesMax: 128 << 10, Limit: 20},
	)
	if err != nil {
		t.Fatal(err)
	}
	if page.Dropped != 0 || len(page.Entries) < 5 {
		t.Fatalf("entries=%d dropped=%d, want split assistant chunks + 3 tool results with 0 dropped", len(page.Entries), page.Dropped)
	}
	var emittedIDs []string
	var resultIDs []string
	usageCount := 0
	for _, raw := range page.Entries {
		if len(raw) > 4<<10 {
			t.Fatalf("emitted entry of %d bytes exceeded EntryMax", len(raw))
		}
		var entry map[string]any
		_ = json.Unmarshal([]byte(raw), &entry)
		if msg, _ := entry["message"].(map[string]any); msg["usage"] != nil {
			usageCount++
		}
		for _, b := range chattest.Blocks(entry) {
			switch b["type"] {
			case "tool_use":
				emittedIDs = append(emittedIDs, b["id"].(string))
			case "tool_result":
				resultIDs = append(resultIDs, b["tool_use_id"].(string))
			}
		}
	}
	if usageCount != 1 {
		t.Fatalf("usage emitted %d times across split chunks, want 1", usageCount)
	}
	if strings.Join(emittedIDs, ",") != strings.Join(resultIDs, ",") || len(emittedIDs) != 3 {
		t.Fatalf("call IDs %v != result IDs %v, want 3 matched calls", emittedIDs, resultIDs)
	}
}

// Prompts mentioning `</USER_REQUEST>` in text or code fences, or unwrapped
// prompts mentioning `<USER_REQUEST>` mid-sentence, must not be truncated.
// Regression: `strings.Index` cutting inside user text on inner XML tags.
func TestAntigravityUserTextPreservesInnerAndUnwrappedRequestTags(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	wrappedWithTag := "<USER_REQUEST>\nFix how agyUserText handles `</USER_REQUEST>` tags\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>"
	unwrappedWithTag := "Explain <USER_REQUEST> extraction in antigravity.go"
	lines := strings.Join([]string{
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","content":` + mustJSON(wrappedWithTag) + `}`,
		`{"step_index":1,"source":"USER_EXPLICIT","type":"USER_INPUT","content":` + mustJSON(unwrappedWithTag) + `}`,
	}, "\n") + "\n"
	now := time.Now()
	writeAgyTranscript(t, home, "conv-tags", lines, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-tags"})

	reader := transcript.New(transcript.Options{AntigravityHome: home})
	page, err := reader.ReadPage(
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)},
		app.TranscriptPageRequest{EntryMax: 64 << 10, BytesMax: 128 << 10, Limit: 10},
	)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Entries) != 2 {
		t.Fatalf("entries = %d, want 2", len(page.Entries))
	}
	var e0, e1 map[string]any
	_ = json.Unmarshal([]byte(page.Entries[0]), &e0)
	_ = json.Unmarshal([]byte(page.Entries[1]), &e1)
	if got := chattest.Block(e0)["text"]; got != "Fix how agyUserText handles `</USER_REQUEST>` tags" {
		t.Fatalf("wrapped prompt = %q, want inner </USER_REQUEST> preserved", got)
	}
	if got := chattest.Block(e1)["text"]; got != unwrappedWithTag {
		t.Fatalf("unwrapped prompt = %q, want full text %q", got, unwrappedWithTag)
	}
}

// interruptedEntries counts the lines the chat reads as a turn the person stopped.
func interruptedEntries(entries []map[string]any) int {
	n := 0
	for _, entry := range entries {
		if message, ok := entry["message"].(map[string]any); ok && message["content"] == "[Request interrupted by user]" {
			n++
		}
	}
	return n
}

// An answer the person stopped with Escape ends its turn. Regression: agy
// writes a CANCELED planner step holding only its thinking and nothing after
// it, the chat took that turn for one still running, and every message sent
// from the chat waited in its queue until something was typed in the terminal.
func TestAntigravityStoppedAnswerEndsItsTurn(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	writeAgyTranscript(t, home, "conv-1",
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"<USER_REQUEST>\nwhy?\n</USER_REQUEST>"}`+"\n"+
			`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"CANCELED","thinking":"Considering the question"}`+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)

	chattest.Eventually(t, "the stopped turn", func() bool { return len(sink.Entries()) == 3 })
	if got := interruptedEntries(sink.Entries()); got != 1 || interruptedEntries(sink.Entries()[2:]) != 1 {
		t.Fatalf("entries = %v, want the thinking then one interruption last", sink.Entries())
	}
}

// A prompt the person stopped before agy wrote any step of it ends its turn
// once agy's summary row says it is idle and has taken that prompt; while the
// row says it runs, the turn stays open. Regression: agy writes nothing for
// such a turn, so the chat held every later message in its queue.
func TestAntigravityPromptStoppedBeforeAnyStepEndsItsTurnWhenAgyIsIdle(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	const conv = "b0e3a047-0656-478f-bb83-ed5c0062d710"
	db, err := sql.Open("sqlite", filepath.Join(home, "conversation_summaries.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	if _, err := db.Exec(`CREATE TABLE conversation_summaries (
		conversation_id text PRIMARY KEY,
		status text NOT NULL,
		last_user_input_step_index integer NOT NULL
	)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO conversation_summaries VALUES (?, 'CASCADE_RUN_STATUS_RUNNING', 2)`, conv); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	writeAgyTranscript(t, home, conv,
		`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"<USER_REQUEST>\nhi\n</USER_REQUEST>"}`+"\n"+
			`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"Hello"}`+"\n"+
			`{"step_index":2,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"<USER_REQUEST>\nlist the primes\n</USER_REQUEST>"}`+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: conv})

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)

	chattest.Eventually(t, "the conversation", func() bool { return len(sink.Entries()) == 3 })
	time.Sleep(3 * time.Second)
	if got := interruptedEntries(sink.Entries()); got != 0 {
		t.Fatalf("an interruption while agy runs: %v", sink.Entries())
	}

	if _, err := db.Exec(`UPDATE conversation_summaries SET status = 'CASCADE_RUN_STATUS_IDLE'`); err != nil {
		t.Fatal(err)
	}
	chattest.Eventually(t, "the stopped prompt's end", func() bool { return interruptedEntries(sink.Entries()) == 1 })
	if len(sink.Entries()) != 4 {
		t.Fatalf("entries = %v, want the interruption after the prompt", sink.Entries())
	}
}

// A conversation agy 1.6.4 wrote (testdata, its paths scrubbed), its model a
// stand-in: a read, a command that failed, edits one and several at a time, a
// new file, the steps, questions answered and skipped, a reply and two
// commands stopped, one declined, a file outside the workspace, a model that
// failed, a command left in the background and a subagent. The chat it reads
// as is saved beside it. Regression: a change to the reader, or a new version
// of agy, that loses one of them.
func TestASavedAntigravityConversationReadsAsItsSavedChat(t *testing.T) {
	sample, err := os.ReadFile(filepath.Join("testdata", "conversation.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	writeAgyTranscript(t, home, "conv-1", string(sample), now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)
	chattest.Eventually(t, "the conversation", sink.HistoryEnded)
	chattest.Saved(t, filepath.Join("testdata", "chat.jsonl"), sink.Entries())
}

// agyLines reads transcript lines from their start.
func agyLines(home string, lines ...string) []map[string]any {
	reader := antigravity.Conversations{Home: home}.Transcriber()
	var entries []map[string]any
	for _, line := range lines {
		for _, raw := range reader.Line([]byte(line), 0) {
			var entry map[string]any
			_ = json.Unmarshal(raw, &entry)
			entries = append(entries, entry)
		}
	}
	return entries
}

const (
	agyPrompt   = `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go"}`
	agyCommands = `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","tool_calls":[` +
		`{"name":"run_command","args":{"CommandLine":"sleep 61"}},{"name":"run_command","args":{"CommandLine":"sleep 62"}}]}`
)

// A turn stopped in agy 1.6 ends there, once: a reply cut short is an error
// with a cancelled context, and commands stopped together are each a canceled
// step. Regression: agy 1.6 no longer marks the reply CANCELED, so the chat
// showed the turn as running and held every message sent after it.
func TestATurnStoppedInTodaysAgyEndsOnce(t *testing.T) {
	for name, lines := range map[string][]string{
		"mid-reply": {`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"ERROR","error":"context canceled by user","content":"The wallet"}`},
		"two commands": {agyCommands,
			`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`,
			`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`},
		"between two tries": {`{"step_index":1,"source":"SYSTEM","type":"ERROR_MESSAGE","status":"DONE","error":"API error (attempt 1): Error 429"}`},
	} {
		next := `{"step_index":9,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go on"}`
		got := agyLines(t.TempDir(), append(append([]string{agyPrompt}, lines...), next)...)
		if n := interruptedEntries(got); n != 1 || interruptedEntries(got[len(got)-2:len(got)-1]) != 1 {
			t.Errorf("%s: %v, want one interruption, before the next prompt", name, got)
		}
	}
}

// A command cancelled in a turn agy goes on with is no end of that turn.
// Regression: "You stopped this turn" over the answer that followed.
func TestACancelledCallAgyAnswersDoesNotEndTheTurn(t *testing.T) {
	got := agyLines(t.TempDir(), agyPrompt, agyCommands,
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`,
		`{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"Skipped both."}`,
		`{"step_index":5,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go on"}`)
	if n := interruptedEntries(got); n != 0 {
		t.Fatalf("%d stop marks in a turn that went on: %v", n, got)
	}
}

// A command the person stopped ends the turn once agy rests, with nothing
// written after it, and also where agy keeps no summary to ask.
func TestAStoppedCommandEndsItsTurnWithNoPromptAfterIt(t *testing.T) {
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	stopped := now.Add(-time.Hour)
	writeAgyTranscript(t, home, "conv-1", strings.Join([]string{agyPrompt, agyCommands,
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`,
		`{"step_index":3,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`,
	}, "\n")+"\n", stopped)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-2 * time.Hour)}, sink)
	chattest.Eventually(t, "the turn's end", func() bool { return interruptedEntries(sink.Entries()) == 1 })
	// It ended when agy last wrote: not when the command began, "Worked for
	// 0s", nor when the session was opened again an hour later.
	got := sink.Entries()
	said, _ := got[len(got)-1]["timestamp"].(string)
	if at, err := time.Parse(time.RFC3339, said); err != nil || at.Sub(stopped).Abs() > 2*time.Second {
		t.Fatalf("the turn ended at %q, want about %v", said, stopped)
	}
}

// A tool the person declined ends the turn too, and only agy's summary says
// so: its transcript stops on the refused step. While agy still works on what
// the tool returned, nothing ends. The summary of a conversation's first
// prompt keeps the index -1, as agy 1.6.4 writes it. Regression: a chat
// waiting forever on a turn that ended with "No".
func TestADeclinedToolEndsItsTurnOnceAgyRests(t *testing.T) {
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	db, err := sql.Open("sqlite", filepath.Join(home, "conversation_summaries.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if _, err := db.Exec(`CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, status text, last_user_input_step_index integer);
		INSERT INTO conversation_summaries VALUES ('conv-1', 'CASCADE_RUN_STATUS_RUNNING', -1)`); err != nil {
		t.Fatal(err)
	}
	writeAgyTranscript(t, home, "conv-1", strings.Join([]string{agyPrompt,
		`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","tool_calls":[{"name":"run_command","args":{"CommandLine":"npm publish"}}]}`,
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"ERROR","error":"permission check failed: user denied permission"}`,
	}, "\n")+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)
	chattest.Eventually(t, "the refusal", func() bool { return len(sink.Entries()) == 3 })
	time.Sleep(2500 * time.Millisecond)
	if n := interruptedEntries(sink.Entries()); n != 0 {
		t.Fatalf("the turn ended while agy runs: %v", sink.Entries())
	}
	if _, err := db.Exec(`UPDATE conversation_summaries SET status = 'CASCADE_RUN_STATUS_IDLE'`); err != nil {
		t.Fatal(err)
	}
	chattest.Eventually(t, "the turn's end", func() bool { return interruptedEntries(sink.Entries()) == 1 })
}

// A command cancelled before or while it ran is drawn as failed, not done.
// Regression: `rm -rf build`, stopped at its approval, shown as run.
func TestACancelledAntigravityCallReadsAsFailed(t *testing.T) {
	got := agyLines(t.TempDir(), agyPrompt, agyCommands,
		`{"step_index":2,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`)
	if block := chattest.Block(got[2]); block["type"] != "tool_result" || block["is_error"] != true {
		t.Fatalf("the cancelled command = %v, want it failed", got[2])
	}
}

// A model that failed ends its turn when agy rests, whether agy wrote the
// failure on the reply or, having said so in the chat, as a message of its
// own; the message says the turn is over by itself. Regression: a chat
// waiting on a model that failed, or an extra stop mark under its error, or
// under a compaction the person asked for.
func TestAFailedAntigravityModelEndsItsTurnOnce(t *testing.T) {
	for name, tc := range map[string]struct {
		line string
		want int
	}{
		"on the reply": {`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"ERROR","error":"400 bad request"}`, 1},
		"as a message": {`{"step_index":1,"source":"SYSTEM","type":"ERROR_MESSAGE","status":"DONE","error":"400 bad request"}`, 0},
		"no failure, a /compact": {`{"step_index":1,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"<USER_REQUEST>\n/compact\n</USER_REQUEST>"}
{"step_index":2,"source":"SYSTEM","type":"CHECKPOINT","status":"DONE","content":"# Resuming"}`, 0},
	} {
		t.Run(name, func(t *testing.T) {
			home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
			db, err := sql.Open("sqlite", filepath.Join(home, "conversation_summaries.db"))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = db.Close() })
			if _, err := db.Exec(`CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, status text, last_user_input_step_index integer);
				INSERT INTO conversation_summaries VALUES ('conv-1', 'CASCADE_RUN_STATUS_IDLE', -1)`); err != nil {
				t.Fatal(err)
			}
			writeAgyTranscript(t, home, "conv-1", agyPrompt+"\n"+tc.line+"\n", now)
			writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
			sink := &chattest.Recorder{}
			chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
				domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)
			chattest.Eventually(t, "the history", sink.HistoryEnded)
			if tc.want > 0 {
				chattest.Eventually(t, "the turn's end", func() bool { return interruptedEntries(sink.Entries()) == tc.want })
			}
			time.Sleep(2500 * time.Millisecond)
			if n := interruptedEntries(sink.Entries()); n != tc.want {
				t.Fatalf("%d stop marks, want %d: %v", n, tc.want, sink.Entries())
			}
		})
	}
}

// agy 1.6.5 web search (`google_search`), page fetch (`google:browse`),
// background task control (`manage_task`), subagent messaging (`send_message`),
// and batch `invoke_subagent` map onto the native chat tool shapes, with each
// child in a batched `invoke_subagent` getting its own Task block and paired
// conversationId result without shifting later FIFO tool results.
func TestAntigravityMapsWebTaskAndBatchSubagentTools(t *testing.T) {
	line := `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:00Z","model":"gemini-4-neon-high","tool_calls":[` +
		`{"name":"google_search","args":{"queries":["oppenheimer","antigravity"]}},` +
		`{"name":"google:browse","args":{"urls":["https://antigravity.google/docs"]}},` +
		`{"name":"manage_task","args":{"Action":"kill","TaskId":"conv/task-1"}},` +
		`{"name":"manage_task","args":{"Action":"status","TaskId":"conv/task-2"}},` +
		`{"name":"invoke_subagent","args":{"Subagents":[{"TypeName":"research","Role":"Inspector","Prompt":"Check it"},{"TypeName":"research","Role":"Verifier","Prompt":"Verify it"}]}},` +
		`{"name":"send_message","args":{"Recipient":"root-1","Message":"Found the bug"}},` +
		`{"name":"update_steps","args":{"steps":[{"title":"Skip me","status":"skipped"}]}}]}`

	tr := (antigravity.Conversations{}).Transcriber()
	out := tr.Line([]byte(line), 64<<10)
	if len(out) != 1 {
		t.Fatalf("entries = %d, want 1", len(out))
	}
	var entry map[string]any
	if err := json.Unmarshal(out[0], &entry); err != nil {
		t.Fatal(err)
	}
	blocks := chattest.Blocks(entry)
	if len(blocks) != 8 {
		t.Fatalf("blocks = %d, want 8", len(blocks))
	}
	want := []struct {
		name  string
		field string
		value string
	}{
		{"WebSearch", "query", "oppenheimer, antigravity"},
		{"WebFetch", "url", "https://antigravity.google/docs"},
		{"KillShell", "shell_id", "conv/task-1"},
		{"BashOutput", "bash_id", "conv/task-2"},
		{"Task", "description", "Inspector"},
		{"Task", "description", "Verifier"},
		{"send_message", "message", "Found the bug"},
	}
	for i, w := range want {
		if blocks[i]["name"] != w.name {
			t.Fatalf("block[%d].name = %v, want %q", i, blocks[i]["name"], w.name)
		}
		input, _ := blocks[i]["input"].(map[string]any)
		if input[w.field] != w.value {
			t.Fatalf("block[%d].input[%q] = %v, want %q", i, w.field, input[w.field], w.value)
		}
	}
	todoInput, _ := blocks[7]["input"].(map[string]any)
	todos, _ := todoInput["todos"].([]any)
	if len(todos) != 1 || todos[0].(map[string]any)["status"] != "completed" {
		t.Fatalf("skipped step mapped to %v, want completed", todos)
	}

	// Feed the 4 preceding tool results, then the single batched subagent result,
	// then the send_message result to verify both children pair and FIFO stays aligned.
	for step := 2; step <= 5; step++ {
		res := fmt.Sprintf(`{"step_index":%d,"source":"MODEL","type":"GENERIC","status":"DONE","content":"ok"}`, step)
		if got := tr.Line([]byte(res), 64<<10); len(got) != 1 {
			t.Fatalf("step %d results = %d, want 1", step, len(got))
		}
	}
	batchRes := tr.Line([]byte(`{"step_index":6,"source":"MODEL","type":"GENERIC","status":"DONE","content":"Created subagents:\n[{\"conversationId\":\"sub-a\"},{\"conversationId\":\"sub-b\"}]"}`), 64<<10)
	if len(batchRes) != 1 {
		t.Fatalf("batch result entries = %d, want 1", len(batchRes))
	}
	var batchEntry map[string]any
	if err := json.Unmarshal(batchRes[0], &batchEntry); err != nil {
		t.Fatal(err)
	}
	resBlocks := chattest.Blocks(batchEntry)
	if len(resBlocks) != 2 {
		t.Fatalf("batch result blocks = %d, want 2", len(resBlocks))
	}
	if resBlocks[0]["tool_use_id"] != blocks[4]["id"] || resBlocks[0]["content"] != `{"conversationId":"sub-a"}` {
		t.Fatalf("resBlocks[0] = %v, want id %v and sub-a", resBlocks[0], blocks[4]["id"])
	}
	if resBlocks[1]["tool_use_id"] != blocks[5]["id"] || resBlocks[1]["content"] != `{"conversationId":"sub-b"}` {
		t.Fatalf("resBlocks[1] = %v, want id %v and sub-b", resBlocks[1], blocks[5]["id"])
	}

	msgRes := tr.Line([]byte(`{"step_index":7,"source":"MODEL","type":"GENERIC","status":"DONE","content":"delivered"}`), 64<<10)
	if len(msgRes) != 1 {
		t.Fatalf("send_message result entries = %d, want 1", len(msgRes))
	}
	var msgEntry map[string]any
	if err := json.Unmarshal(msgRes[0], &msgEntry); err != nil {
		t.Fatal(err)
	}
	if got := chattest.Block(msgEntry); got["tool_use_id"] != blocks[6]["id"] {
		t.Fatalf("send_message result tool_use_id = %v, want %v", got["tool_use_id"], blocks[6]["id"])
	}
}

// A chat of agy's goes tail first. What breaks this: a turn the person
// stopped, which only the next prompt says, with no end once a page is cut
// between the two.
func TestAnAntigravityChatGoesTailFirst(t *testing.T) {
	var lines []string
	step := func(line string) {
		_, rest, _ := strings.Cut(line, ",")
		lines = append(lines, fmt.Sprintf(`{"step_index":%d,%s`, len(lines), rest))
	}
	cancelled := `{"step_index":0,"source":"MODEL","type":"GENERIC","status":"CANCELED","content":"Step was canceled"}`
	for i := range 100 {
		step(agyPrompt)
		step(agyCommands)
		step(cancelled)
		step(cancelled)
		if i%2 == 0 {
			step(`{"step_index":0,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"Skipped both."}`)
		}
	}
	tailFirst(t, lines)
}

// One turn too long to find its opening near the end is cut inside. What
// breaks this: the result after the cut reads as no call's.
func TestAnAntigravityTurnCutInsideKeepsItsCallsTogether(t *testing.T) {
	lines := []string{agyPrompt}
	written := strings.Repeat("x", 40_000)
	for step := 1; step < 400; step += 2 {
		lines = append(lines,
			fmt.Sprintf(`{"step_index":%d,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"Next.","tool_calls":[{"name":"write_to_file","args":{"TargetFile":"/f%d","CodeContent":"%s"}}]}`, step, step, written),
			fmt.Sprintf(`{"step_index":%d,"source":"MODEL","type":"CODE_ACTION","status":"DONE","content":"Created file %d"}`, step+1, step))
	}
	tailFirst(t, lines)
}

// tailFirst holds a conversation of lines to chattest.TailFirst.
func tailFirst(t *testing.T, lines []string) {
	t.Helper()
	home, worktree, now := t.TempDir(), t.TempDir(), time.Now()
	writeAgyTranscript(t, home, "conv-1", strings.Join(lines, "\n")+"\n", now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "conv-1"})
	chattest.TailFirst(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)})
}
