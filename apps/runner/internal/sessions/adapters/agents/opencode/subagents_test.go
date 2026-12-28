package opencode_test

import (
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// OpenCode runs a subagent (`task`) in a conversation of its own, which its
// call names (`state.metadata.sessionId`): the chat reads that conversation
// through the same API while the call runs, and once more after it ends,
// each line marked as the subagent's, with its kind, task and model.
// Regression: an OpenCode subagent showed as a call with no work under it.
func TestAnOpenCodeSubagentsConversationReachesTheChatUnderItsCall(t *testing.T) {
	oc := newServer(t)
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
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)

	chattest.Eventually(t, "the subagent", func() bool {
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
	chattest.Eventually(t, "the subagent's work and end", func() bool {
		metas, lines := chattest.Subagents(sink)
		return metas["ses_child"]["state"] == "completed" && len(lines["ses_child"]) == 3
	})
	_, lines := chattest.Subagents(sink)
	if call := chattest.Block(lines["ses_child"][1]); call["name"] != "Bash" {
		t.Fatalf("the subagent's call = %v", call)
	}
}

// A subagent whose conversation OpenCode will not serve (one it deleted)
// never holds up the session's own. Regression: the refusal ended the
// whole read before anything was sent, again at each retry, and the Chat
// tab waited for a history that never came.
func TestAnOpenCodeSubagentOpenCodeWillNotServeLeavesTheChatAlone(t *testing.T) {
	oc := newServer(t)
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
	sink := &chattest.Recorder{}
	follow(t, domain.AgentServer{Port: oc.port(t), Password: password}, sink)
	chattest.Eventually(t, "the session's own conversation", func() bool {
		for _, entry := range sink.Entries() {
			if entry["isSidechain"] != true && entry["type"] == "user" && chattest.Block(entry)["tool_use_id"] == "call-task" {
				return true
			}
		}
		return false
	})
}
