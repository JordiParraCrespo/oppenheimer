package transcript_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A Claude Code subagent keeps its conversation in a file of its own beside
// the session's, and the chat follows it there: the subagent's entry names
// the `Agent` call that started it, its kind and its task, and says it runs
// until its meta says it finished; each line it writes arrives marked as its
// own, after the session's history. A subagent with no meta yet waits, since
// nothing else says which call it belongs to. Regression: a subagent's work
// never reached the chat, which showed only its call and, at the end, its
// answer (the files are Claude Code 2.1's, read off its own folder).
func TestAClaudeCodeSubagentsWorkReachesTheChatUnderItsCall(t *testing.T) {
	projects := write(t, snapshotLine, promptLine,
		`{"type":"assistant","uuid":"a-1","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_agent","name":"Agent","input":{"description":"Find the picker","subagent_type":"Explore","prompt":"Where is the repo picker?"}}]}}`)
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation, "subagents")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	child := filepath.Join(dir, "agent-aefc16f829bffe71f.jsonl")
	meta := filepath.Join(dir, "agent-aefc16f829bffe71f.meta.json")
	writeFile(t, child,
		`{"type":"user","isSidechain":true,"agentId":"aefc16f829bffe71f","uuid":"s-1","message":{"role":"user","content":"Where is the repo picker?"}}`,
		`{"type":"attachment","isSidechain":true,"agentId":"aefc16f829bffe71f","attachment":{"type":"date"}}`,
		`{"type":"assistant","isSidechain":true,"agentId":"aefc16f829bffe71f","uuid":"s-2","message":{"role":"assistant","model":"claude-haiku-5-5","content":[{"type":"tool_use","id":"toolu_grep","name":"Grep","input":{"pattern":"RepoPicker"}}]}}`)
	// A second subagent with no meta yet.
	writeFile(t, filepath.Join(dir, "agent-b2.jsonl"),
		`{"type":"user","isSidechain":true,"agentId":"b2","message":{"role":"user","content":"Too soon"}}`)
	writeFile(t, meta, `{"agentType":"Explore","description":"Find the picker","toolUseId":"toolu_agent","spawnDepth":1,"finished":false}`)

	sink := &batches{}
	follow(t, projects, sink)
	eventually(t, "the subagent's lines", func() bool {
		_, lines := chattest.Subagents(sink)
		return len(lines["aefc16f829bffe71f"]) == 2
	})
	metas, lines := chattest.Subagents(sink)
	got := metas["aefc16f829bffe71f"]
	if got["parentToolUseId"] != "toolu_agent" || got["agentType"] != "Explore" || got["description"] != "Find the picker" || got["state"] != "running" {
		t.Fatalf("subagent entry = %v, want its call, kind, task and running", got)
	}
	if _, ok := metas["b2"]; ok || len(lines["b2"]) > 0 {
		t.Fatal("a subagent with no meta was sent")
	}
	if call := blockOf(lines["aefc16f829bffe71f"][1]); call["name"] != "Grep" {
		t.Fatalf("the subagent's call = %v", call)
	}
	for _, entry := range sink.Entries()[:2] {
		if entry["isSidechain"] == true || entry["type"] == chat.SubagentEntryType {
			t.Fatal("a subagent's entry came before the session's own history")
		}
	}

	chattest.Append(t, child, `{"type":"user","isSidechain":true,"agentId":"aefc16f829bffe71f","uuid":"s-3","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_grep","content":"src/repo-picker.tsx"}]}}`)
	writeFile(t, meta, `{"agentType":"Explore","description":"Find the picker","toolUseId":"toolu_agent","spawnDepth":1,"finished":true}`)
	eventually(t, "the subagent's end", func() bool {
		metas, lines := chattest.Subagents(sink)
		return metas["aefc16f829bffe71f"]["state"] == "completed" && len(lines["aefc16f829bffe71f"]) == 3
	})
}

// OpenCode runs a subagent (`task`) in a conversation of its own, which its
// call names (`state.metadata.sessionId`): the chat reads that conversation
// through the same API while the call runs, and once more after it ends,
// each line marked as the subagent's, with its kind, task and model.
// Regression: an OpenCode subagent showed as a call with no work under it.
func TestAnOpenCodeSubagentsConversationReachesTheChatUnderItsCall(t *testing.T) {
	oc := newOpenCode(t)
	oc.conversation("ses_main", 1_700_000_000_000)
	task := func(status string) map[string]any {
		state := map[string]any{
			"status": status,
			"input":  map[string]any{"description": "Find the picker", "prompt": "Where is it?", "subagent_type": "explore"},
			"time":   map[string]any{"start": 1_700_000_002_000},
			"metadata": map[string]any{
				"parentSessionId": "ses_main", "sessionId": "ses_child",
				"model": map[string]any{"modelID": "claude-haiku-5-5", "providerID": "anthropic"},
			},
		}
		if status == "completed" {
			state["output"] = "In src/repo-picker.tsx"
		}
		return map[string]any{"id": "prt-task", "type": "tool", "callID": "call-task", "tool": "task", "state": state}
	}
	oc.say("ses_main", userMessage("msg_1", "find the picker"))
	oc.say("ses_main", assistantMessage("msg_2", false, task("running")))
	oc.say("ses_child", userMessage("msg_c1", "Where is it?"))
	sink := &batches{}
	followOpenCode(t, domain.AgentServer{Port: oc.port(t), Password: openCodePassword}, sink)

	eventually(t, "the subagent", func() bool {
		_, lines := chattest.Subagents(sink)
		return len(lines["ses_child"]) == 1
	})
	metas, _ := chattest.Subagents(sink)
	got := metas["ses_child"]
	if got["parentToolUseId"] != "call-task" || got["agentType"] != "explore" || got["model"] != "claude-haiku-5-5" || got["state"] != "running" {
		t.Fatalf("subagent entry = %v", got)
	}

	oc.say("ses_child", assistantMessage("msg_c2", true, bashCall("completed")))
	oc.say("ses_main", assistantMessage("msg_2", true, task("completed")))
	eventually(t, "the subagent's work and end", func() bool {
		metas, lines := chattest.Subagents(sink)
		return metas["ses_child"]["state"] == "completed" && len(lines["ses_child"]) == 3
	})
	_, lines := chattest.Subagents(sink)
	if call := blockOf(lines["ses_child"][1]); call["name"] != "Bash" {
		t.Fatalf("the subagent's call = %v", call)
	}
}

// A subagent whose conversation OpenCode will not serve (one it deleted)
// never holds up the session's own. Regression: the refusal ended the
// whole read before anything was sent, again at each retry, and the Chat
// tab waited for a history that never came.
func TestAnOpenCodeSubagentOpenCodeWillNotServeLeavesTheChatAlone(t *testing.T) {
	oc := newOpenCode(t)
	oc.conversation("ses_main", 1_700_000_000_000)
	oc.say("ses_main", userMessage("msg_1", "find the picker"))
	oc.say("ses_main", assistantMessage("msg_2", true, map[string]any{
		"id": "prt-task", "type": "tool", "callID": "call-task", "tool": "task",
		"state": map[string]any{
			"status": "completed", "output": "done",
			"input":    map[string]any{"description": "Find it", "subagent_type": "explore"},
			"time":     map[string]any{"start": 1_700_000_002_000, "end": 1_700_000_003_000},
			"metadata": map[string]any{"sessionId": "ses_gone_child"},
		},
	}))
	sink := &batches{}
	followOpenCode(t, domain.AgentServer{Port: oc.port(t), Password: openCodePassword}, sink)
	eventually(t, "the session's own conversation", func() bool {
		for _, entry := range sink.Entries() {
			if entry["isSidechain"] != true && entry["type"] == "user" && blockOf(entry)["tool_use_id"] == "call-task" {
				return true
			}
		}
		return false
	})
}

func writeFile(t *testing.T, path string, lines ...string) {
	t.Helper()
	body := ""
	for _, line := range lines {
		body += line + "\n"
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(tmp, path); err != nil {
		t.Fatal(err)
	}
}
