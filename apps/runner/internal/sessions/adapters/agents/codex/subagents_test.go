package codex_test

import (
	"encoding/json"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A Codex subagent is a thread with a rollout of its own, in the session's
// directory: it is followed as the session's subagent, never taken for the
// session's own conversation however new it is, with its nickname, role
// and path as Codex named them and its state off its turns, and a thread it
// started in turn is the session's too. Regressions: a spawned agent's
// rollout, newer than the session's, took over the session's Chat tab; and
// the session's own rollout, whose `source` is a word (`"cli"`) where a
// subagent's is an object, failed to read and left the Chat tab empty.
func TestACodexSubagentsRolloutIsFollowedAsTheSessionsSubagent(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	created := time.Now().Add(-time.Minute)
	writeRollout(t, sessions, "main", time.Now().Add(-10*time.Second),
		// A conversation of its own names its source as a word, a subagent's as an object.
		rolloutLine("session_meta", map[string]any{"id": "thr-main", "cwd": worktree, "source": "cli"}),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "Review the wallet"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "spawn_agent", "call_id": "call_spawn",
			"arguments": `{"message":"Read the tests","agent_type":"explorer"}`}),
		rolloutLine("response_item", map[string]any{"type": "function_call_output", "call_id": "call_spawn",
			"output": `{"agent_id":"thr-child","nickname":"Ada"}`}))
	spawned := func(id, parent string) map[string]any {
		return map[string]any{"id": id, "cwd": worktree, "parent_thread_id": parent, "source": map[string]any{
			"subagent": map[string]any{"thread_spawn": map[string]any{
				"parent_thread_id": parent, "depth": 1, "agent_path": "/root/" + id, "agent_nickname": "Ada", "agent_role": "explorer",
			}},
		}}
	}
	child := writeRollout(t, sessions, "child", time.Now(),
		rolloutLine("session_meta", spawned("thr-child", "thr-main")),
		rolloutLine("event_msg", map[string]any{"type": "task_started"}),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "exec_command", "call_id": "call_rg",
			"arguments": `{"cmd":"rg wallet"}`}),
		rolloutLine("event_msg", map[string]any{"type": "token_count",
			"info": map[string]any{"last_token_usage": map[string]any{"total_tokens": 31000}, "model_context_window": 270000}}))
	writeRollout(t, sessions, "grandchild", time.Now(), rolloutLine("session_meta", spawned("thr-grandchild", "thr-child")))
	writeRollout(t, sessions, "stranger", time.Now(), rolloutLine("session_meta", spawned("thr-stranger", "thr-other")))

	sink := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}),
		domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: created}, sink)
	chattest.Eventually(t, "the subagent", func() bool {
		metas, lines := chattest.Subagents(sink)
		return metas["thr-child"]["tokens"] == float64(31000) && len(lines["thr-child"]) == 1
	})
	if prompt := chattest.Block(sink.Entries()[0]); prompt["text"] != "Review the wallet" {
		t.Fatalf("the session's chat starts with %v, want its own prompt", prompt)
	}
	metas, lines := chattest.Subagents(sink)
	got := metas["thr-child"]
	if got["name"] != "Ada" || got["agentType"] != "explorer" || got["path"] != "/root/thr-child" || got["state"] != "running" {
		t.Fatalf("subagent entry = %v", got)
	}
	if status := lines["thr-child"][0]; chattest.Block(status)["name"] != "Bash" {
		t.Fatalf("the subagent's line = %v, want its command (and never its status)", status)
	}
	if _, ok := metas["thr-grandchild"]; !ok {
		t.Fatal("a subagent's own subagent was not followed")
	}
	if _, ok := metas["thr-stranger"]; ok {
		t.Fatal("another conversation's subagent was followed")
	}

	chattest.Append(t, child, rolloutLine("event_msg", map[string]any{"type": "task_complete"}))
	chattest.Eventually(t, "the subagent's end", func() bool {
		metas, _ := chattest.Subagents(sink)
		return metas["thr-child"]["state"] == "completed"
	})
}

// A subagent's line is sent the same, byte for byte, by every attachment,
// however far into its file each starts sending, so the console holds it
// once. Regression: Codex numbers a rollout's lines, and the subagent's
// lines were numbered from where an attachment started (its tail of a long
// file, or again after a batch the link refused), so a reconnect drew a
// Codex subagent's steps twice.
func TestACodexSubagentsLineReadsTheSameToEveryAttachment(t *testing.T) {
	sessions, worktree := t.TempDir(), t.TempDir()
	created := time.Now().Add(-time.Minute)
	writeRollout(t, sessions, "main", time.Now().Add(-10*time.Second),
		rolloutLine("session_meta", map[string]any{"id": "thr-main", "cwd": worktree}),
		rolloutLine("event_msg", map[string]any{"type": "user_message", "message": "Go"}))
	reasoning := func(n int) string {
		return rolloutLine("response_item", map[string]any{"type": "reasoning", "summary": []any{
			map[string]any{"type": "summary_text", "text": strings.Repeat("x", 200<<10) + strconv.Itoa(n)},
		}})
	}
	child := writeRollout(t, sessions, "child", time.Now(),
		rolloutLine("session_meta", map[string]any{"id": "thr-child", "cwd": worktree, "parent_thread_id": "thr-main"}),
		reasoning(1), reasoning(2), reasoning(3),
		rolloutLine("response_item", map[string]any{"type": "function_call", "name": "exec_command", "call_id": "call_rg", "arguments": `{"cmd":"rg wallet"}`}))
	session := domain.Session{Agent: domain.AgentCodex, Worktree: worktree, Created: created}
	commandOf := func(sink *chattest.Recorder) string {
		_, lines := chattest.Subagents(sink)
		for _, entry := range lines["thr-child"] {
			if chattest.Block(entry)["name"] == "Bash" {
				raw, _ := json.Marshal(entry)
				return string(raw)
			}
		}
		return ""
	}

	first := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}), session, first)
	chattest.Eventually(t, "the first attachment's command", func() bool { return commandOf(first) != "" })
	// The file grows past the tail the first attachment started at.
	chattest.Append(t, child, reasoning(4), reasoning(5))
	second := &chattest.Recorder{}
	chattest.Follow(t, transcript.New(transcript.Options{CodexSessions: sessions}), session, second)
	chattest.Eventually(t, "the second attachment's command", func() bool { return commandOf(second) != "" })
	if commandOf(first) != commandOf(second) {
		t.Fatalf("the same line was sent two ways:\n%s\n%s", commandOf(first), commandOf(second))
	}
}
