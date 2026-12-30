package chat

// SubagentEntryType names the chat entry that says what one subagent is: the
// call that started it, what kind of agent it is, and how it stands. Its
// own lines follow as the transcript's lines do, each marked `isSidechain`
// and carrying the subagent's id (`agentId`), so the console can hang its
// work under the call that started it whatever order they arrive in.
const SubagentEntryType = "oppenheimer.subagent"

// The states a subagent entry carries.
const (
	SubagentRunning   = "running"
	SubagentCompleted = "completed"
	SubagentFailed    = "failed"
	SubagentStopped   = "stopped"
)

// Subagent is one subagent as its listing found it.
type Subagent struct {
	// Path is its conversation file.
	Path string
	// Meta is what is known of it without reading its lines; State is ""
	// when only its lines tell.
	Meta SubagentMeta
}

// SubagentMeta is the subagent entry the console reads.
type SubagentMeta struct {
	Type string `json:"type"`
	// ID is the subagent's own id: Claude Code's agent id, Codex's thread.
	ID string `json:"id"`
	// ParentToolUseID is the call that started it, when its files say;
	// otherwise the console matches the call by what its output names
	// (Codex's `spawn_agent` answers with the thread or the task's name).
	ParentToolUseID string `json:"parentToolUseId,omitempty"`
	// Path is where it sits among the agents (Codex's `/root/explorer`).
	Path string `json:"path,omitempty"`
	// AgentType is its kind (`Explore`, `general-purpose`, a Codex role).
	AgentType   string `json:"agentType,omitempty"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
	Model       string `json:"model,omitempty"`
	State       string `json:"state,omitempty"`
	// Tokens is what its context held at its last answer, when counted.
	Tokens int64 `json:"tokens,omitempty"`
}
