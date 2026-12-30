package qwen

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Conversations reads Qwen Code's conversations, for the chat view and for a
// restart. Qwen keeps each in `projects/<project>/chats/<session id>.jsonl`
// under its home, `<project>` being the folder it runs in with
// every character outside [A-Za-z0-9] a dash (`sanitizeCwd`), and creates
// the file with its first record, not at launch. Each line is one whole
// record: `{uuid, parentUuid, sessionId, timestamp, type, …}`, `message`
// in Gemini's `Content` shape (`{role, parts}`). The shape is Qwen's own
// and undocumented; this reads Qwen Code 0.28.4's, off the files real
// sessions wrote, and reads each field loosely by name.
//
// What the chat shows: a `user` record the person sent (`real_user`), an
// `assistant` record's parts (its text, a `thought` part as thinking, a
// `functionCall` as a tool call), and a `tool_result` record's
// `functionResponse`, an error when its `toolCallResult.status` is not
// `success`, and the turn's end when it is `cancelled`. Every `system` record
// (telemetry, snapshots, the memory catalog Qwen hands the model as a user
// message, a `/clear`, a rewind) is left out, line by line, so it can never
// take a place in a page.
//
// A rewind (Esc twice, "Restore conversation") appends a `rewind` record
// whose `parentUuid` is the turn it went back to, and leaves the turns it
// dropped in the file; the chat still shows them.
type Conversations struct {
	// Projects is Qwen Code's `projects/` folder.
	Projects string
}

var (
	_ chat.Source        = Conversations{}
	_ chat.TurnCutter    = Conversations{}
	_ chat.CurrentReader = Conversations{}
	_ chat.SavedReader   = Conversations{}
)

// nonAlnum is what `sanitizeCwd` replaces with a dash.
var nonAlnum = regexp.MustCompile(`[^a-zA-Z0-9]`)

// Finder implements chat.Source.
func (q Conversations) Finder(session domain.Session) (func() string, bool) {
	if !chat.ConversationPattern.MatchString(session.Launch.Conversation) {
		return nil, false
	}
	return func() string { return q.file(session) }, true
}

// CurrentConversation implements chat.CurrentReader: the conversation the
// session's Qwen is in now, by the rule its chat follows, or the one the
// session holds while Qwen has written none.
func (q Conversations) CurrentConversation(session domain.Session) string {
	path := q.file(session)
	if path == "" {
		return session.Launch.Conversation
	}
	return strings.TrimSuffix(filepath.Base(path), ".jsonl")
}

// file is the session's conversation file, "" while there is none.
//
// Launched, it is the one named by the session's id (`--session-id`). But
// Qwen moves to a conversation of its own choosing on a `/clear`, and on a
// `--continue` with nothing saved (a restart the runner could not look for
// it at), and a later `--continue` keeps to that one; a second Qwen window
// would read the same way, so a session takes none
// (domain.Session.TakesSecond). In a worktree session, whose
// folder is its own and never reused, the newest conversation written
// there since the session was created is that one. In a folder another
// Qwen may share, the newest may be the other's, so only the named one is
// followed.
func (q Conversations) file(session domain.Session) string {
	conversation := session.Launch.Conversation
	if !chat.ConversationPattern.MatchString(conversation) || q.Projects == "" {
		return ""
	}
	named, _ := filepath.Glob(filepath.Join(q.Projects, "*", "chats", conversation+".jsonl"))
	pinned := chat.Newest(named)
	if session.Place == domain.PlaceFolder {
		return pinned
	}
	if session.Cwd() == "" && pinned == "" {
		return ""
	}
	chats := filepath.Join(q.Projects, nonAlnum.ReplaceAllString(session.Cwd(), "-"), "chats")
	if pinned != "" {
		chats = filepath.Dir(pinned)
	}
	candidates, _ := filepath.Glob(filepath.Join(chats, "*.jsonl"))
	best, bestAt := pinned, int64(0)
	if info, err := os.Stat(pinned); pinned != "" && err == nil {
		bestAt = info.ModTime().UnixNano()
	}
	for _, path := range candidates {
		if path == pinned || !chat.ConversationPattern.MatchString(strings.TrimSuffix(filepath.Base(path), ".jsonl")) {
			continue
		}
		info, err := os.Stat(path)
		if err != nil || info.ModTime().Before(session.Created) || info.ModTime().UnixNano() <= bestAt {
			continue
		}
		if internal(path) {
			continue
		}
		best, bestAt = path, info.ModTime().UnixNano()
	}
	return best
}

// SavedConversation implements chat.SavedReader: whether Qwen has written
// the session's conversation down, whose file is created with its first
// record, not at launch. NotSaved only when the
// conversation's `<id>.runtime.json`, which Qwen writes at launch (watched,
// 0.28.4), is here without it: that shows Qwen keeps its chats where the
// runner looks (not under a `QWEN_RUNTIME_DIR`, or a `QWEN_HOME` only its
// shell has). An archived one (`chats/archive/`), one never launched here,
// or an id it could not look for is SavingUnknown, which leaves the restart
// to `--continue`: `--session-id` would exit on an id Qwen already holds.
func (q Conversations) SavedConversation(session domain.Session) domain.Saving {
	conversation := session.Launch.Conversation
	if !chat.ConversationPattern.MatchString(conversation) || q.Projects == "" {
		return domain.SavingUnknown
	}
	chats := filepath.Join(q.Projects, "*", "chats")
	written, err := filepath.Glob(filepath.Join(chats, conversation+".jsonl"))
	if err != nil {
		return domain.SavingUnknown
	}
	if len(written) > 0 {
		return domain.Saved
	}
	archived, _ := filepath.Glob(filepath.Join(chats, "archive", conversation+".jsonl"))
	launched, _ := filepath.Glob(filepath.Join(chats, conversation+".runtime.json"))
	if len(archived) == 0 && len(launched) > 0 {
		return domain.NotSaved
	}
	return domain.SavingUnknown
}

// internal reports a conversation Qwen keeps for one of its own agents
// rather than for the person (a `session_source` record naming `agent` or
// `agent-host`), which `--continue` passes over as well.
func internal(path string) bool {
	file, err := os.Open(path) //nolint:gosec // a conversation file under Qwen's own folder, its name checked by chat.ConversationPattern
	if err != nil {
		return false
	}
	defer func() { _ = file.Close() }()
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 0, 64<<10), 1<<20)
	for n := 0; n < 8 && scanner.Scan(); n++ {
		line := scanner.Bytes()
		if !bytes.Contains(line, []byte(`"session_source"`)) {
			continue
		}
		var r record
		if json.Unmarshal(line, &r) == nil && r.Subtype == "session_source" {
			source := r.SystemPayload.SourceType
			return source == "agent" || source == "agent-host"
		}
	}
	return false
}

// Transcriber implements chat.Source.
func (Conversations) Transcriber() chat.Transcriber { return chat.LineByLine(entry) }

// OpensTurn implements chat.TurnCutter: a turn opens where the person sent
// something, so the console can page older turns.
func (Conversations) OpensTurn(line, _ []byte) bool {
	if !bytes.Contains(line, []byte(`"real_user"`)) {
		return false
	}
	var r record
	return json.Unmarshal(line, &r) == nil && r.Type == "user" && r.Provenance == "real_user"
}

// record is one line of a Qwen conversation, read loosely.
type record struct {
	UUID       string `json:"uuid"`
	Timestamp  string `json:"timestamp"`
	Type       string `json:"type"`
	Subtype    string `json:"subtype"`
	Provenance string `json:"provenance"`
	Model      string `json:"model"`
	Message    struct {
		Parts []part `json:"parts"`
	} `json:"message"`
	ToolCallResult struct {
		CallID string `json:"callId"`
		Status string `json:"status"`
		// Display is what Qwen draws for the result, by tool: a text for
		// most, the answers for a question.
		Display json.RawMessage `json:"resultDisplay"`
	} `json:"toolCallResult"`
	SystemPayload struct {
		SourceType  string  `json:"sourceType"`
		DisplayText *string `json:"displayText"`
	} `json:"systemPayload"`
}

// part is one part of a message: text (a thought when `thought` is
// set), a file, a call to a tool, or a tool's response.
type part struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought"`
	// InlineData is a file's bytes, in base64.
	InlineData *struct {
		Data string `json:"data"`
	} `json:"inlineData"`
	FileData     json.RawMessage `json:"fileData"`
	FunctionCall *struct {
		ID   string         `json:"id"`
		Name string         `json:"name"`
		Args map[string]any `json:"args"`
	} `json:"functionCall"`
	FunctionResponse *struct {
		ID       string          `json:"id"`
		Response json.RawMessage `json:"response"`
	} `json:"functionResponse"`
}

// added matches what Qwen adds to a message after the person typed it,
// each block to its end marker or to the end: an `@file`'s contents, an MCP
// resource's, a UserPromptSubmit hook's context and a system reminder (its
// export and its transcript projection drop the same, 0.28.4).
var added = regexp.MustCompile(`(?s)\n?--- Content from referenced files ---.*?(?:--- End of content ---|$)` +
	`|\n?--- Content from MCP resource [^\n]*---.*?(?:--- End of MCP resource [^\n]*---|$)` +
	`|<qwen:user-prompt-submit-context>.*?(?:</qwen:user-prompt-submit-context>|$)` +
	`|<system-reminder>.*?(?:</system-reminder>|$)`)

// said is what the person said in a user record: the text Qwen kept to
// show (`systemPayload.displayText`) when it kept one, otherwise the text
// parts joined as Qwen joins them, without what it added. The parts of an
// `@file` message are the typed text, then the file's header, contents and
// end marker, each a part of its own (watched), so they are joined first.
func said(r record) string {
	if shown := r.SystemPayload.DisplayText; shown != nil {
		return *shown
	}
	var typed strings.Builder
	for _, part := range r.Message.Parts {
		if !part.Thought {
			typed.WriteString(part.Text)
		}
	}
	return strings.TrimRight(added.ReplaceAllString(typed.String(), ""), "\n")
}

// entry is one record as the chat's entry, or none.
func entry(raw []byte, max int) ([]byte, bool) {
	var r record
	if json.Unmarshal(raw, &r) != nil || r.UUID == "" {
		return nil, false
	}
	var entries [][]byte
	switch r.Type {
	case "user":
		if r.Provenance != "" && r.Provenance != "real_user" {
			return nil, false
		}
		var blocks []chat.Block
		if text := said(r); strings.TrimSpace(text) != "" {
			cut, truncated := chat.Truncate(text, chat.TextMax)
			blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
		}
		for _, part := range r.Message.Parts {
			switch {
			case part.InlineData != nil:
				blocks = append(blocks, chat.ImageBlock(chat.InlineImage(part.InlineData.Data)))
			case len(part.FileData) > 0:
				blocks = append(blocks, chat.ImageBlock(nil))
			}
		}
		entries = chat.PromptEntry(r.UUID, r.Timestamp, blocks, max)
	case "assistant":
		var blocks []chat.Block
		for _, part := range r.Message.Parts {
			switch {
			case part.FunctionCall != nil:
				name, input := tool(part.FunctionCall.Name, part.FunctionCall.Args)
				compact, cut := chat.CompactValue(input, chat.ToolInputMax)
				blocks = append(blocks, chat.Block{Type: "tool_use", ID: part.FunctionCall.ID, Name: name, Input: compact, Truncated: cut})
			case part.Thought && strings.TrimSpace(part.Text) != "":
				cut, truncated := chat.Truncate(part.Text, chat.ThinkingMax)
				blocks = append(blocks, chat.Block{Type: "thinking", Thinking: cut, Truncated: truncated})
			case strings.TrimSpace(part.Text) != "":
				cut, truncated := chat.Truncate(part.Text, chat.TextMax)
				blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
			}
		}
		if len(blocks) == 0 {
			return nil, false
		}
		entries = chat.Encode(chat.Entry{
			Type: "assistant", UUID: r.UUID, Timestamp: r.Timestamp,
			Message: chat.Message{Role: "assistant", Model: r.Model, Content: blocks},
		})
	case "tool_result":
		var blocks []chat.Block
		stopped := false
		for _, part := range r.Message.Parts {
			if part.FunctionResponse == nil {
				continue
			}
			text, failed := response(part.FunctionResponse.Response)
			if said, ok := answers(r.ToolCallResult.Display); ok && !failed {
				text = said
			}
			cut, truncated := chat.Truncate(text, chat.ToolResultMax)
			id := part.FunctionResponse.ID
			if id == "" {
				id = r.ToolCallResult.CallID
			}
			failed = failed || (r.ToolCallResult.Status != "" && r.ToolCallResult.Status != "success")
			// No other line says the person stopped the turn, or refused the
			// call, which ends it too.
			stopped = stopped || r.ToolCallResult.Status == "cancelled"
			blocks = append(blocks, chat.Block{Type: "tool_result", ToolUseID: id, IsError: failed, Content: cut, Truncated: truncated})
		}
		if stopped {
			blocks = append(blocks, chat.Block{Type: "text", Text: chat.Interrupted})
		}
		entries = chat.UserEntry(r.UUID, r.Timestamp, blocks)
	}
	if len(entries) != 1 || len(entries[0]) > max {
		return nil, false
	}
	return entries[0], true
}

// response is what a tool answered: `{output}`, or `{error}` for one
// that failed or was refused.
func response(raw json.RawMessage) (string, bool) {
	var answer map[string]any
	if json.Unmarshal(raw, &answer) != nil {
		return string(raw), false
	}
	if text, ok := answer["error"].(string); ok && text != "" {
		return text, true
	}
	if text, ok := answer["output"].(string); ok {
		return text, false
	}
	if len(answer) == 0 {
		return "", false
	}
	return string(raw), false
}

// answers is what the person answered a question with, as the console reads an
// AskUserQuestion's answers off its result: `{"answers":{"<question>":
// "<answer>"}}`. The text Qwen gives the model names each by its short header,
// which two questions may share; the display names it by the question
// (0.28.4, 0.33.1).
func answers(display json.RawMessage) (string, bool) {
	var shown struct {
		Type    string `json:"type"`
		Answers []struct {
			Question string `json:"question"`
			Answer   string `json:"answer"`
		} `json:"answers"`
	}
	if json.Unmarshal(display, &shown) != nil || shown.Type != "ask_user_question_answers" {
		return "", false
	}
	given := map[string]string{}
	for _, one := range shown.Answers {
		given[one.Question] = one.Answer
	}
	return chat.AnswersText(given)
}

// tool is a call as the chat knows it, by Qwen's tool names
// (`ToolNames`), whose arguments are already Claude Code's for the files
// (`file_path`, `old_string`, `new_string`); any other keeps its own name.
func tool(name string, args map[string]any) (string, map[string]any) {
	if args == nil {
		args = map[string]any{}
	}
	switch name {
	case "run_shell_command":
		return "Bash", map[string]any{"command": args["command"], "description": args["description"]}
	case "read_file":
		return "Read", args
	case "write_file":
		return "Write", args
	case "edit":
		return "Edit", args
	case "grep_search":
		return "Grep", args
	case "glob":
		return "Glob", args
	case "list_directory":
		return "LS", args
	case "todo_write":
		return "TodoWrite", args
	case "agent":
		return "Task", args
	case "web_fetch":
		return "WebFetch", args
	case "web_search":
		return "WebSearch", args
	case "ask_user_question":
		// The console answers a question in the agent's terminal, and types the
		// keys of the dialog named here (`questionPickerOf`): Claude Code's
		// unless one is.
		args["dialog"] = "qwen"
		return chat.QuestionTool, args
	case "exit_plan_mode":
		return "ExitPlanMode", args
	}
	if name == "" {
		name = "tool"
	}
	return name, args
}
