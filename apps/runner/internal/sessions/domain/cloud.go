package domain

// CloudStarted is a session an agent's vendor started in its own cloud.
type CloudStarted struct {
	// ID is the vendor's id for it: Claude Code's `session_…`, a Codex thread,
	// an Antigravity conversation.
	ID string
	// URL is its page in the vendor's own app.
	URL string
	// Title is the name the agent gave it, when it said one.
	Title string
}

// The statuses a Codex cloud task is reported in, as the host's ledger keeps
// them.
const (
	// CodexPending is a task queued or running.
	CodexPending = "pending"
	// CodexReady is a finished task whose diff is ready to apply.
	CodexReady = "ready"
	// CodexApplied is a finished task whose diff was applied somewhere: a
	// status only the CLI this runner used to drive reported, kept so a
	// ledger written then still reads as settled.
	CodexApplied = "applied"
	// CodexError is a task that failed or was stopped.
	CodexError = "error"
)

// CodexSettled reports whether a task's status will not change again on its
// own: finished or failed.
func CodexSettled(status string) bool {
	return status == CodexReady || status == CodexApplied || status == CodexError
}
