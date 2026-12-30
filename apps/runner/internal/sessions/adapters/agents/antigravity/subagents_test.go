package antigravity_test

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func createSummariesDB(t *testing.T, home string) *sql.DB {
	t.Helper()
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(home, "conversation_summaries.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	_, err = db.Exec(`CREATE TABLE conversation_summaries (
		conversation_id TEXT PRIMARY KEY,
		workspace_uris TEXT,
		parent_conversation_id TEXT,
		spawner_conversation_id TEXT,
		nesting_depth INTEGER,
		agent_name TEXT,
		status TEXT,
		killed INTEGER,
		last_modified_time INTEGER,
		last_user_input_step_index INTEGER
	)`)
	if err != nil {
		t.Fatal(err)
	}
	return db
}

// Antigravity subagents live in `conversation_summaries.db` linked by
// `parent_conversation_id` (or `spawner_conversation_id`) and write their own
// `transcript_full.jsonl` under `brain/<id>/`. Regression: subagents staying
// raw JSON blobs with no live steps, nested subagents missed, or another
// conversation's subagents leaking in.
func TestAntigravitySubagentsFollowDescendantsAndStates(t *testing.T) {
	home := t.TempDir()
	now := time.Now()
	db := createSummariesDB(t, home)

	writeAgyTranscript(t, home, "root-1", "{\"step_index\":0,\"source\":\"USER_EXPLICIT\",\"type\":\"USER_INPUT\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:00Z\",\"content\":\"<USER_REQUEST>\\ncheck\\n</USER_REQUEST>\"}\n", now)
	writeAgyTranscript(t, home, "child-running", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:01Z\",\"model\":\"gemini-4-hydrogen-medium\",\"input_tokens\":5000,\"cache_read_tokens\":1000,\"output_tokens\":80,\"tool_calls\":[{\"name\":\"read_file\",\"args\":{\"Path\":\"/tmp/a.js\"}}]}\n", now)
	writeAgyTranscript(t, home, "child-done", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:02Z\",\"model\":\"gemini-4-hydrogen-medium\",\"content\":\"Done.\"}\n", now)
	writeAgyTranscript(t, home, "grandchild-killed", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:03Z\",\"content\":\"Stopped.\"}\n", now)
	writeAgyTranscript(t, home, "other-child", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:04Z\",\"content\":\"Not ours.\"}\n", now)

	insert := func(id, parent, spawner, agentName, status string, killed int) {
		t.Helper()
		_, err := db.Exec(
			`INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, spawner_conversation_id, nesting_depth, agent_name, status, killed, last_modified_time, last_user_input_step_index) VALUES (?, '[]', ?, ?, 1, ?, ?, ?, 100, -1)`,
			id, parent, spawner, agentName, status, killed,
		)
		if err != nil {
			t.Fatal(err)
		}
	}
	insert("child-running", "root-1", "root-1", "research", "CASCADE_RUN_STATUS_RUNNING", 0)
	insert("child-done", "", "root-1", "self", "CASCADE_RUN_STATUS_IDLE", 0)
	insert("grandchild-killed", "child-running", "child-running", "research", "CASCADE_RUN_STATUS_IDLE", 1)
	insert("other-child", "unrelated-root", "unrelated-root", "research", "CASCADE_RUN_STATUS_IDLE", 0)
	writeAgyTranscript(t, home, "child-failed", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"ERROR\",\"created_at\":\"2026-12-30T08:00:06Z\",\"error\":\"boom\"}\n", now)
	insert("child-failed", "root-1", "root-1", "research", "CASCADE_RUN_STATUS_ERROR", 0)
	writeAgyTranscript(t, home, "child-canceled", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"CANCELED\",\"created_at\":\"2026-12-30T08:00:07Z\",\"content\":\"\"}\n", now)
	insert("child-canceled", "root-1", "root-1", "research", "CASCADE_RUN_STATUS_CANCELED", 0)
	// A row with SQL NULL optional columns must still be read, never silently dropped.
	writeAgyTranscript(t, home, "child-nulls", "{\"step_index\":1,\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"status\":\"DONE\",\"created_at\":\"2026-12-30T08:00:05Z\",\"content\":\"Ok.\"}\n", now)
	if _, err := db.Exec(
		`INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, spawner_conversation_id, nesting_depth, agent_name, status, killed, last_modified_time, last_user_input_step_index) VALUES ('child-nulls', NULL, 'root-1', NULL, 1, NULL, NULL, NULL, 50, -1)`,
	); err != nil {
		t.Fatal(err)
	}
	// More than 50 newer subagents in unrelated sessions must never crowd out root-1's descendants.
	for i := range 60 {
		if _, err := db.Exec(
			`INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, spawner_conversation_id, nesting_depth, agent_name, status, killed, last_modified_time, last_user_input_step_index) VALUES (?, '[]', 'other-session', 'other-session', 1, 'research', 'CASCADE_RUN_STATUS_IDLE', 0, ?, -1)`,
			"crowd-"+string(rune('a'+i%26))+string(rune('0'+i/26)), 1000+i,
		); err != nil {
			t.Fatal(err)
		}
	}

	mainPath := filepath.Join(home, "brain", "root-1", ".system_generated", "logs", "transcript_full.jsonl")
	got := (antigravity.Conversations{Home: home}).Subagents(mainPath)
	if len(got) != 6 {
		t.Fatalf("Subagents = %d (%+v), want 6 descendants", len(got), got)
	}
	byID := map[string]chat.Subagent{}
	for _, sub := range got {
		byID[sub.Meta.ID] = sub
	}
	if byID["child-running"].Meta.State != chat.SubagentRunning || byID["child-running"].Meta.AgentType != "research" {
		t.Fatalf("child-running meta = %+v", byID["child-running"].Meta)
	}
	if byID["child-done"].Meta.State != chat.SubagentCompleted || byID["child-done"].Meta.AgentType != "self" {
		t.Fatalf("child-done meta = %+v", byID["child-done"].Meta)
	}
	if byID["grandchild-killed"].Meta.State != chat.SubagentStopped {
		t.Fatalf("grandchild-killed state = %q, want stopped", byID["grandchild-killed"].Meta.State)
	}
	if byID["child-failed"].Meta.State != chat.SubagentFailed {
		t.Fatalf("child-failed state = %q, want failed", byID["child-failed"].Meta.State)
	}
	if byID["child-canceled"].Meta.State != chat.SubagentStopped {
		t.Fatalf("child-canceled state = %q, want stopped", byID["child-canceled"].Meta.State)
	}
	if byID["child-nulls"].Meta.State != chat.SubagentRunning {
		t.Fatalf("child-nulls meta = %+v, want running", byID["child-nulls"].Meta)
	}
	if _, leaked := byID["other-child"]; leaked {
		t.Fatalf("unrelated conversation's subagent leaked into Subagents")
	}

	// SubagentLine extracts input + cache_read tokens from PLANNER_RESPONSE.
	line := []byte(`{"source":"MODEL","type":"PLANNER_RESPONSE","input_tokens":2300,"cache_read_tokens":3200,"output_tokens":90}`)
	if state, tokens := (antigravity.Conversations{}).SubagentLine(line); state != "" || tokens != 5500 {
		t.Fatalf("SubagentLine = (%q, %d), want (\"\", 5500)", state, tokens)
	}
}

// Following an Antigravity session emits both `oppenheimer.subagent` metadata
// and `isSidechain: true` entries for its subagents.
func TestFollowingAnAntigravitySessionEmitsSubagentLines(t *testing.T) {
	home := t.TempDir()
	worktree := filepath.Join(t.TempDir(), "worktree")
	if err := os.MkdirAll(worktree, 0o700); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	db := createSummariesDB(t, home)

	parentBody := `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-30T08:00:00Z","content":"<USER_REQUEST>\nDelegate\n</USER_REQUEST>"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:01Z","model":"gemini-4-hydrogen-medium","tool_calls":[{"name":"invoke_subagent","args":{"TypeName":"research","Role":"Inspector","Prompt":"Check math.js"}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-30T08:00:01Z","content":"Created At: 2026-12-30T08:00:01Z\nCompleted At: 2026-12-30T08:00:01Z\nCreated the following subagent:\n{\n  \"conversationId\": \"sub-1\"\n}"}
`
	childBody := `{"step_index":0,"source":"SYSTEM","type":"SYSTEM_MESSAGE","status":"DONE","created_at":"2026-12-30T08:00:01Z","content":"hidden"}
{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-30T08:00:02Z","model":"gemini-4-hydrogen-medium","input_tokens":5210,"cache_read_tokens":0,"output_tokens":49,"tool_calls":[{"name":"read_file","args":{"Path":"/tmp/math.js"}}]}
{"step_index":2,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-30T08:00:02Z","content":"Created At: 2026-12-30T08:00:02Z\nCompleted At: 2026-12-30T08:00:02Z\nexport const add = (a, b) => a - b;"}
`
	writeAgyTranscript(t, home, "root-2", parentBody, now)
	writeAgyTranscript(t, home, "sub-1", childBody, now)
	writeAgyLastConversations(t, home, map[string]string{worktree: "root-2"})
	_, err := db.Exec(
		`INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, spawner_conversation_id, nesting_depth, agent_name, status, killed, last_modified_time, last_user_input_step_index) VALUES ('sub-1', '[]', 'root-2', 'root-2', 1, 'research', 'CASCADE_RUN_STATUS_IDLE', 0, 100, -1)`,
	)
	if err != nil {
		t.Fatal(err)
	}

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{AntigravityHome: home}),
		domain.Session{Agent: domain.AgentAntigravity, Place: domain.PlaceWorktree, Worktree: worktree, Created: now.Add(-time.Minute)}, sink)

	chattest.Eventually(t, "subagent meta and sidechain entries", func() bool {
		var sawMeta, sawSidechain bool
		for _, entry := range sink.Entries() {
			if entry["type"] == chat.SubagentEntryType && entry["id"] == "sub-1" {
				sawMeta = true
			}
			if entry["isSidechain"] == true && entry["agentId"] == "sub-1" {
				sawSidechain = true
			}
		}
		return sawMeta && sawSidechain
	})
	for _, entry := range sink.Entries() {
		if entry["type"] == chat.SubagentEntryType && entry["id"] == "sub-1" {
			raw, _ := json.Marshal(entry)
			if entry["state"] != chat.SubagentCompleted || entry["agentType"] != "research" {
				t.Fatalf("subagent meta = %s", raw)
			}
		}
	}
}

// When a subagent exhausts retries, agy returns its summary status to
// `CASCADE_RUN_STATUS_IDLE` while writing the terminal error only to
// `conversations/<id>.db`. Such a child must be reported as `failed`, not
// `completed`; a child that only had a retryable error or recovered stays
// `completed`.
func TestAntigravityIdleSubagentWithTerminalFailureIsMarkedFailed(t *testing.T) {
	home := t.TempDir()
	now := time.Now()
	db := createSummariesDB(t, home)

	writeAgyTranscript(t, home, "root-fail", `{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","content":"go"}`+"\n", now)
	writeAgyTranscript(t, home, "sub-failed", `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"working"}`+"\n", now)
	writeAgyTranscript(t, home, "sub-recovered", `{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","content":"done"}`+"\n", now)
	_, err := db.Exec(
		`INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, spawner_conversation_id, nesting_depth, agent_name, status, killed, last_modified_time, last_user_input_step_index) VALUES
		('sub-failed', '[]', 'root-fail', 'root-fail', 1, 'research', 'CASCADE_RUN_STATUS_IDLE', 0, 200, -1),
		('sub-recovered', '[]', 'root-fail', 'root-fail', 1, 'research', 'CASCADE_RUN_STATUS_IDLE', 0, 100, -1)`,
	)
	if err != nil {
		t.Fatal(err)
	}

	writeStepsDB := func(id string, rows []struct {
		idx      int
		stepType int
		payload  []byte
	}) {
		t.Helper()
		p := filepath.Join(home, "conversations", id+".db")
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			t.Fatal(err)
		}
		sdb, err := sql.Open("sqlite", p)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = sdb.Close() })
		if _, err := sdb.Exec(`CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, step_payload blob)`); err != nil {
			t.Fatal(err)
		}
		for _, r := range rows {
			if _, err := sdb.Exec(`INSERT INTO steps VALUES (?, ?, ?)`, r.idx, r.stepType, r.payload); err != nil {
				t.Fatal(err)
			}
		}
	}

	writeStepsDB("sub-failed", []struct {
		idx      int
		stepType int
		payload  []byte
	}{
		{1, 17, agyErrorStep("Agent execution terminated due to error.", "Error 429, Message: Quota exceeded., Status: RESOURCE_EXHAUSTED, Details: []", now)},
	})
	writeStepsDB("sub-recovered", []struct {
		idx      int
		stepType int
		payload  []byte
	}{
		{1, 17, agyErrorStep("", "API error (attempt 1): transient", now)},
		{2, 1, nil},
	})

	mainPath := filepath.Join(home, "brain", "root-fail", ".system_generated", "logs", "transcript_full.jsonl")
	got := (antigravity.Conversations{Home: home}).Subagents(mainPath)
	byID := map[string]chat.Subagent{}
	for _, s := range got {
		byID[s.Meta.ID] = s
	}
	if byID["sub-failed"].Meta.State != chat.SubagentFailed {
		t.Fatalf("sub-failed state = %q, want %q", byID["sub-failed"].Meta.State, chat.SubagentFailed)
	}
	if byID["sub-recovered"].Meta.State != chat.SubagentCompleted {
		t.Fatalf("sub-recovered state = %q, want %q", byID["sub-recovered"].Meta.State, chat.SubagentCompleted)
	}
}
