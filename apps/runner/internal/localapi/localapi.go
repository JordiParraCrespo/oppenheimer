// Package localapi is the bodies that the runner's commands (internal/cli) and
// the daemon (internal/daemon) share on the local socket, whether a command is
// typed on the host or run by a session's agent or a bot's turn.
package localapi

import (
	"encoding/json"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// ChildRequest is `POST /v1/sessions/{id}/children`.
type ChildRequest struct {
	Agent         string `json:"agent"`
	Task          string `json:"task"`
	Name          string `json:"name,omitempty"`
	Repo          string `json:"repo,omitempty"`
	Base          string `json:"base,omitempty"`
	Here          bool   `json:"here,omitempty"`
	OutliveParent bool   `json:"outliveParent,omitempty"`
	Quiet         bool   `json:"quiet,omitempty"`
	Keep          bool   `json:"keep,omitempty"`
}

// CreateRequest is `POST /v1/sessions`: `runner sessions create`'s flags.
type CreateRequest struct {
	Repo     string `json:"repo"`
	Remote   string `json:"remote"`
	Base     string `json:"base,omitempty"`
	Branch   string `json:"branch,omitempty"`
	Existing bool   `json:"existing,omitempty"`
	Name     string `json:"name,omitempty"`
	Agent    string `json:"agent,omitempty"`
	// Account is the paired account the session is for; empty on a machine
	// paired with none.
	Account string `json:"account,omitempty"`
	Shell   Shell  `json:"shell,omitempty"`
}

// Shell is what the daemon's git needs of the shell a command was typed in
// (sessionsdomain.ShellGit).
type Shell map[string]string

// CloseRequest is `POST /v1/sessions/{id}/close`.
type CloseRequest struct {
	Push  bool  `json:"push"`
	Force bool  `json:"force"`
	Shell Shell `json:"shell,omitempty"`
}

// RestartRequest is `POST /v1/sessions/{id}/restart`.
type RestartRequest struct {
	Shell Shell `json:"shell,omitempty"`
}

// EndRequest is `POST /v1/sessions/end`: end every terminal the runner has on
// this host, or one account's.
type EndRequest struct {
	Account string `json:"account,omitempty"`
}

// Ended is its answer.
type Ended struct {
	Sessions []string `json:"sessions"`
	// Failed says why the others could not be ended.
	Failed *Failure `json:"failed,omitempty"`
}

// Failure is a problem inside an answer that also holds what went well.
type Failure struct {
	Code   string `json:"code"`
	Status int    `json:"status"`
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
}

// FailureOf is err as an answer carries it.
func FailureOf(err error) *Failure {
	if err == nil {
		return nil
	}
	p := problem.From(err)
	return &Failure{Code: p.Code, Status: p.Status, Title: p.Title, Detail: p.Detail}
}

// Err is the failure as the problem it was.
func (f *Failure) Err() error {
	if f == nil {
		return nil
	}
	return problem.New(f.Code, f.Status, f.Title).WithDetail("%s", f.Detail)
}

// KeepRequest is `POST /v1/sessions/{id}/keep`.
type KeepRequest struct {
	Keep bool `json:"keep"`
}

// TextRequest is a line for a session's agent: a message or a report.
type TextRequest struct {
	Text string `json:"text"`
}

// WaitRequest is `POST /v1/sessions/{id}/wait`.
type WaitRequest struct {
	Children []string `json:"children,omitempty"`
	// TimeoutSeconds bounds the wait; the children keep running past it.
	TimeoutSeconds int `json:"timeoutSeconds,omitempty"`
}

// Child is what the commands print of a session.
type Child struct {
	ID      string                        `json:"id"`
	Name    string                        `json:"name"`
	Agent   string                        `json:"agent"`
	State   string                        `json:"state"`
	Parent  string                        `json:"parent,omitempty"`
	Folder  string                        `json:"folder"`
	Program *sessionsdomain.ProgramStatus `json:"program,omitempty"`
}

// ChildOf is a session as the commands print it.
func ChildOf(s sessionsdomain.Session) Child {
	return Child{
		ID: s.ID, Name: s.Name, Agent: string(s.Agent), State: string(s.State),
		Parent: s.Parent, Folder: s.Cwd(), Program: s.Program,
	}
}

// ChildrenOf is each of sessions as ChildOf.
func ChildrenOf(sessions []sessionsdomain.Session) []Child {
	out := make([]Child, 0, len(sessions))
	for _, s := range sessions {
		out = append(out, ChildOf(s))
	}
	return out
}

// ShareRequest is `runner sessions send-file`'s body: an absolute path, as
// the agent's own folder resolved it, and the agent's line about it.
type ShareRequest struct {
	Path    string `json:"path"`
	Caption string `json:"caption,omitempty"`
}

// SharedFile is what the command prints of a shared file.
type SharedFile struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	MediaType string `json:"mediaType"`
	Size      int64  `json:"size"`
	Preview   bool   `json:"preview"`
}

// WatchPullRequest is `runner sessions watch-pr`'s body.
type WatchPullRequest struct {
	Repo   string `json:"repo,omitempty"`
	Number int    `json:"number"`
	Watch  bool   `json:"watch"`
}

// VisualRequest is `runner sessions show`'s body: the spec as the agent wrote it.
type VisualRequest struct {
	Visual json.RawMessage `json:"visual"`
}

// Visual is what the command prints of a visual it showed.
type Visual struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Blocks int    `json:"blocks"`
}

// WakeRequest is `runner sessions wake-in`'s body.
type WakeRequest struct {
	DelaySeconds int64  `json:"delaySeconds"`
	Text         string `json:"text"`
}

// JobStartRequest is `opp job start`'s body.
type JobStartRequest struct {
	Bot     string   `json:"bot"`
	Turn    string   `json:"turn,omitempty"`
	Name    string   `json:"name"`
	Command []string `json:"command"`
	Publish []string `json:"publish,omitempty"`
}

// ToolCallRequest is one call, its arguments as the model wrote them.
type ToolCallRequest struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
	ToolUseID string `json:"toolUseId,omitempty"`
}
