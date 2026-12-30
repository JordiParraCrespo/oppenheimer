// Package parts follows a conversation kept as messages made of parts, in a
// store that is asked for them: the shape OpenCode gave its conversations,
// which other agents keep theirs in too. An agent gives the Store; what is
// sent of it, and when, is here.
package parts

import (
	"context"
	"encoding/json"
	"path/filepath"
	"regexp"
)

// idPattern is the shape of a store's own ids (`ses_…`): anything
// else is never put in a path.
var idPattern = regexp.MustCompile(`^[0-9A-Za-z_-]{1,128}$`)

// Compaction is the mode of a reply that sums the conversation up for the
// model: the chat says it was compacted, and leaves the summary out.
const Compaction = "compaction"

// Aborted is the name of the error on a reply the person stopped.
const Aborted = "MessageAbortedError"

// ToolCalls is how a reply finishes that another is to follow.
const ToolCalls = "tool-calls"

// Store is where an agent's conversations are read: its API, or its database.
type Store interface {
	// Sessions is the conversations kept for directory, or every one when it
	// is ""; Roots narrows them.
	Sessions(ctx context.Context, directory string) ([]Session, error)
	// Messages is a conversation's messages, oldest first: its last limit, or
	// all of them when limit is 0.
	Messages(ctx context.Context, session string, limit int) ([]Message, error)
	// Events calls changed while the conversation may have changed, until ctx
	// ends or the store stops saying; one that says nothing is read on the
	// follower's slower poll.
	Events(ctx context.Context, changed func(conversation string)) error
}

// Idler is a Store that says whether an agent is at work in a conversation.
type Idler interface {
	// Idle reports that no turn runs in the conversation: none waits on a
	// tool, a permission or an answer either.
	Idle(ctx context.Context, session string) (bool, error)
}

// Roots is the root conversations the store has in directory touched
// since since. The store is asked for the directory's alone, and each answer
// is checked against it too, for a version that lists the whole repository's.
func Roots(ctx context.Context, store Store, since int64, directory string) ([]Session, error) {
	sessions, err := store.Sessions(ctx, directory)
	if err != nil {
		return nil, err
	}
	roots := sessions[:0]
	for _, s := range sessions {
		if s.ParentID != "" || s.Time.Updated < since || !idPattern.MatchString(s.ID) {
			continue
		}
		if directory != "" && s.Directory != "" && filepath.Clean(s.Directory) != directory {
			continue
		}
		roots = append(roots, s)
	}
	return roots, nil
}

// Newest is the id of the most recently touched of sessions that keep
// holds for, or "".
func Newest(sessions []Session, keep func(Session) bool) string {
	var newest Session
	for _, s := range sessions {
		if keep(s) && (newest.ID == "" || s.Time.Updated > newest.Time.Updated) {
			newest = s
		}
	}
	return newest.ID
}

// Directory is directory as a conversation names its own: as the
// process found it, its links resolved.
func Directory(directory string) string {
	if directory == "" {
		return ""
	}
	directory = filepath.Clean(directory)
	if resolved, err := filepath.EvalSymlinks(directory); err == nil {
		directory = resolved
	}
	return directory
}

// What the chat reads of a conversation, loosely: each part type uses a
// few of these fields.
type (
	Session struct {
		ID        string `json:"id"`
		ParentID  string `json:"parentID"`
		Directory string `json:"directory"`
		Time      struct {
			Created int64 `json:"created"`
			Updated int64 `json:"updated"`
		} `json:"time"`
	}
	Message struct {
		Info  Info   `json:"info"`
		Parts []Part `json:"parts"`
	}
	Info struct {
		ID   string `json:"id"`
		Role string `json:"role"`
		Time struct {
			Created   int64 `json:"created"`
			Completed int64 `json:"completed"`
		} `json:"time"`
		ModelID string `json:"modelID"`
		// Mode is what the reply is for: Compaction for a summary.
		Mode string `json:"mode"`
		// Finish is why the model stopped: ToolCalls when it means to go on
		// with what its calls answer.
		Finish string `json:"finish"`
		Tokens *struct {
			Input int64 `json:"input"`
			// Output leaves out Reasoning, which is billed as output.
			Output    int64 `json:"output"`
			Reasoning int64 `json:"reasoning"`
			Cache     struct {
				Read  int64 `json:"read"`
				Write int64 `json:"write"`
			} `json:"cache"`
		} `json:"tokens"`
		Error *Failure `json:"error"`
	}
	// Failure is why a reply ended before its turn did.
	Failure struct {
		Name string `json:"name"`
		Data struct {
			Message string `json:"message"`
			// Code is what ZCode calls the error.
			Code string `json:"code"`
		} `json:"data"`
	}
	Part struct {
		ID        string `json:"id"`
		Type      string `json:"type"`
		Text      string `json:"text"`
		Synthetic bool   `json:"synthetic"`
		Ignored   bool   `json:"ignored"`
		// URL is a file's address: its bytes, for one pasted.
		URL    string `json:"url"`
		Time   *Span  `json:"time"`
		CallID string `json:"callID"`
		Tool   string `json:"tool"`
		State  *struct {
			Status string          `json:"status"`
			Input  json.RawMessage `json:"input"`
			Output string          `json:"output"`
			Error  string          `json:"error"`
			Time   *Span           `json:"time"`
			// Metadata is what a tool says of itself: the `task` tool,
			// the conversation its subagent runs in; a command, how it
			// exited (OpenCode) or whether it failed (ZCode), which its
			// status does not say.
			Metadata *Metadata `json:"metadata"`
		} `json:"state"`
		Mime string `json:"mime"`
	}
	Metadata struct {
		Exit            json.RawMessage `json:"exit"`
		ProviderIsError bool            `json:"providerIsError"`
		SessionID       string          `json:"sessionId"`
		Model           *struct {
			ModelID string `json:"modelID"`
		} `json:"model"`
		// Answers is what each question of a `question` was answered with.
		Answers json.RawMessage `json:"answers"`
	}
	Span struct {
		Start int64 `json:"start"`
		End   int64 `json:"end"`
	}
)
