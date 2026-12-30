package grok

import (
	"bytes"
	"encoding/json"
	"maps"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Grok keeps each session in `sessions/<encoded cwd>/<session id>/` under
// its home, and the conversation there as `updates.jsonl`: the Agent Client
// Protocol's session updates, one a line, as its own clients are sent them.
// The session's id is the one the runner launched it with (`--session-id`),
// so the folder is found by that name, whichever directory it is filed under.
//
// ACP sends what the agent says and thinks as chunks, a word or a few at a
// time, so the chat's entries are made of runs: a run of one kind of chunk
// is one reply, one thought or one prompt, sent once a different update
// arrives or the file has been quiet for quietFor. Prompts more than
// messageGap apart are two, the first stopped before Grok's first word. A tool
// call is an `Edit`, `Bash` or the like by its ACP kind and its raw input,
// sent once it runs and again, as its result, once it has ended; an edit whose
// input does not say what it changes waits for its end, which is when its diff
// is known. A plan is the chat's task list. Beside ACP's own, Grok says which
// of its tools a call is and how each turn ended (seen on 1.0.116).
const quietFor = 1500 * time.Millisecond

// messageGap is more than separates the chunks of one message, which Grok
// writes within a millisecond of each other. A line with no finer time than
// its second can read a whole second after the chunk before it.
const messageGap = time.Second

// Conversations reads Grok's sessions, under its `sessions/` folder.
type Conversations struct {
	Sessions string
}

var _ chat.TurnCutter = Conversations{}

// Finder implements chat.Finder.
func (c Conversations) Finder(session domain.Session) (func() string, bool) {
	conversation := session.Launch.Conversation
	if !chat.ConversationPattern.MatchString(conversation) {
		return nil, false
	}
	return func() string {
		matches, err := filepath.Glob(filepath.Join(c.Sessions, "*", conversation, "updates.jsonl"))
		if err != nil {
			return ""
		}
		return chat.Newest(matches)
	}, true
}

// Transcriber implements chat.Transcriber.
func (Conversations) Transcriber() chat.Transcriber {
	return &chatReader{tools: map[string]*toolCall{}}
}

// OpensTurn implements chat.TurnCutter: a prompt comes in chunks, as a reply
// does, and opens with the first.
func (Conversations) OpensTurn(line, before []byte) bool {
	return promptChunk(line) && !promptChunk(before)
}

func promptChunk(line []byte) bool {
	if !bytes.Contains(line, []byte(`"user_message_chunk"`)) {
		return false
	}
	update, _ := acpOf(line)
	return update != nil && runOf[update.SessionUpdate] == "user"
}

// acpUpdate is one ACP session update, read loosely: each kind uses a few of
// these fields.
type acpUpdate struct {
	SessionUpdate string          `json:"sessionUpdate"`
	Content       json.RawMessage `json:"content"`
	ToolCallID    string          `json:"toolCallId"`
	Title         string          `json:"title"`
	Kind          string          `json:"kind"`
	Status        string          `json:"status"`
	StopReason    string          `json:"stop_reason"`
	// Error is why a turn that failed did: `data` in the words of the API
	// that refused it, where it has them.
	Error *struct {
		Message string          `json:"message"`
		Data    json.RawMessage `json:"data"`
	} `json:"error"`
	// AgentResult is what Grok itself says of a turn that failed.
	AgentResult string          `json:"agent_result"`
	RawInput    json.RawMessage `json:"rawInput"`
	RawOutput   json.RawMessage `json:"rawOutput"`
	Locations   []struct {
		Path string `json:"path"`
	} `json:"locations"`
	Entries []struct {
		Content string `json:"content"`
		Status  string `json:"status"`
	} `json:"entries"`
	Meta struct {
		ModelID string `json:"modelId"`
		Tool    struct {
			Name string `json:"name"`
		} `json:"x.ai/tool"`
	} `json:"_meta"`
}

// acpContent is a content block, or a tool call's content item, which wraps
// a block (`content`) or is a diff of one file.
type acpContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
	// Data is an image's bytes, in base64.
	Data    string          `json:"data"`
	Content json.RawMessage `json:"content"`
	Path    string          `json:"path"`
	OldText *string         `json:"oldText"`
	NewText string          `json:"newText"`
}

// toolCall is what is known of one tool call so far: the call and its
// updates merged.
type toolCall struct {
	// name is Grok's own name for the tool; "" from a version that says none.
	name                string
	title, kind, status string
	input               map[string]any
	output              []string
	// said is whether the last update carried output, even none.
	said      bool
	rawOutput json.RawMessage
	path      string
	oldText   *string
	newText   string
	diff      bool
	at        string
	// drawn is whether the call has been sent; its result goes when it ends.
	drawn bool
}

// runOf is the run each kind of chunk belongs to.
var runOf = map[string]string{
	"user_message_chunk":  "user",
	"agent_message_chunk": "agent",
	"agent_thought_chunk": "thought",
}

// chatReader reads one session's updates, from its start or from where a turn
// opens (OpensTurn).
type chatReader struct {
	// at is where the line being read starts in the file.
	at int64
	// model is the one the turn runs, said with its prompt.
	model string
	// run is the chunks of one kind not yet sent: "user", "agent" or
	// "thought", their text, and the files that came with it: an image's
	// source, or nil.
	run      string
	runText  strings.Builder
	runFiles []json.RawMessage
	runID    string
	runAt    string
	// unanswered is whether a prompt was the last thing Grok wrote.
	unanswered bool
	tools      map[string]*toolCall
}

// LineAt implements chat.LinePlacer.
func (g *chatReader) LineAt(at int64) { g.at = at }

func (g *chatReader) Line(raw []byte, max int) [][]byte {
	update, at := acpOf(raw)
	if update == nil {
		return nil
	}
	id := "grok-" + strconv.FormatInt(g.at, 10)
	switch update.SessionUpdate {
	case "user_message_chunk", "agent_message_chunk", "agent_thought_chunk":
		kind := runOf[update.SessionUpdate]
		var out [][]byte
		if kind != g.run || kind == "user" && apart(g.runAt, at) {
			out = g.flush(max)
			// Grok writes nothing of a turn stopped before its first word: a
			// prompt follows a prompt.
			if kind == "user" && g.unanswered && apart(g.runAt, at) {
				out = append(out, interrupted(id+":stopped", g.runAt)...)
			}
			g.run, g.runID, g.runAt = kind, id, at
		}
		g.unanswered = kind == "user"
		if update.Meta.ModelID != "" {
			g.model = update.Meta.ModelID
		}
		var block acpContent
		if json.Unmarshal(update.Content, &block) == nil {
			switch block.Type {
			case "text":
				g.runText.WriteString(block.Text)
			case "image":
				g.runFiles = append(g.runFiles, chat.InlineImage(block.Data))
			case "resource", "resource_link":
				g.runFiles = append(g.runFiles, nil)
			}
		}
		return out
	case "tool_call", "tool_call_update":
		out := g.flush(max)
		g.unanswered = false
		return append(out, g.call(update, at)...)
	case "turn_completed":
		out := g.flush(max)
		g.unanswered = false
		if said := failure(update); said != "" {
			cut, truncated := chat.Truncate("**Error**: "+said, chat.TextMax)
			out = append(out, g.stop(at)...)
			return append(out, g.say(id, at, chat.Block{Type: "text", Text: cut, Truncated: truncated})...)
		}
		if update.StopReason != "cancelled" {
			return out
		}
		return append(append(out, g.stop(at)...), interrupted(id, at)...)
	case "plan":
		out := g.flush(max)
		var todos []any
		for _, entry := range update.Entries {
			todos = append(todos, map[string]any{"content": entry.Content, "status": entry.Status})
		}
		out = append(out, g.say(id, at, chat.Block{Type: "tool_use", ID: id, Name: "TodoWrite", Input: map[string]any{"todos": todos}})...)
		return append(out, chat.UserEntry(id+":result", at, []chat.Block{{Type: "tool_result", ToolUseID: id}})...)
	}
	return nil
}

// interrupted is the line that says the person stopped the turn.
func interrupted(id, at string) [][]byte {
	return chat.Encode(chat.Entry{Type: "user", UUID: id, Timestamp: at, Message: chat.Message{Role: "user", Content: chat.Interrupted}})
}

// apart is whether two pieces of what the person sent are two messages: Grok
// writes one message's at once, and nothing between two when the first was
// stopped before its first word.
func apart(before, after string) bool {
	from, err := time.Parse(time.RFC3339Nano, before)
	if err != nil {
		return false
	}
	to, err := time.Parse(time.RFC3339Nano, after)
	return err == nil && to.Sub(from) > messageGap
}

// failure is why the turn failed, "" for one that did not.
func failure(update *acpUpdate) string {
	if update.Error == nil {
		return ""
	}
	var said string
	if json.Unmarshal(update.Error.Data, &said) != nil || said == "" {
		said = update.AgentResult
	}
	if said == "" {
		said = update.Error.Message
	}
	// What follows a blank line is Grok's account of its own setup.
	said, _, _ = strings.Cut(said, "\n\n")
	return said
}

func (g *chatReader) Quiet(since time.Duration, max int) [][]byte {
	if since < quietFor {
		return nil
	}
	return g.flush(max)
}

func (g *chatReader) Holds() bool { return g.runText.Len() > 0 || len(g.runFiles) > 0 }

// flush sends the run of chunks held: a prompt, a reply or a thought.
func (g *chatReader) flush(max int) [][]byte {
	kind, text, files, id, at := g.run, g.runText.String(), g.runFiles, g.runID, g.runAt
	g.run, g.runFiles = "", nil
	g.runText.Reset()
	if strings.TrimSpace(text) == "" && len(files) == 0 {
		return nil
	}
	switch kind {
	case "user":
		var blocks []chat.Block
		if strings.TrimSpace(text) != "" {
			cut, truncated := chat.Truncate(text, chat.TextMax)
			blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
		}
		for _, source := range files {
			blocks = append(blocks, chat.ImageBlock(source))
		}
		return chat.PromptEntry(id, at, blocks, max)
	case "agent":
		cut, truncated := chat.Truncate(text, chat.TextMax)
		return g.say(id, at, chat.Block{Type: "text", Text: cut, Truncated: truncated})
	case "thought":
		cut, truncated := chat.Truncate(text, chat.ThinkingMax)
		return g.say(id, at, chat.Block{Type: "thinking", Thinking: cut, Truncated: truncated})
	}
	return nil
}

// say is one assistant entry.
func (g *chatReader) say(id, at string, blocks ...chat.Block) [][]byte {
	return chat.Encode(chat.Entry{
		Type: "assistant", UUID: id, Timestamp: at,
		Message: chat.Message{Role: "assistant", Model: g.model, Content: blocks},
	})
}

// stop ends the calls a stopped turn leaves open, as ones that did not finish:
// Grok writes no end for them.
func (g *chatReader) stop(at string) [][]byte {
	var out [][]byte
	for _, id := range slices.Sorted(maps.Keys(g.tools)) {
		if g.tools[id].drawn {
			out = append(out, chat.UserEntry(id+":result", at, []chat.Block{{Type: "tool_result", ToolUseID: id, IsError: true}})...)
		}
	}
	clear(g.tools)
	return out
}

// call merges a tool call's update into what is known of it, and sends the
// call once it runs and its result once it has ended.
func (g *chatReader) call(update *acpUpdate, at string) [][]byte {
	if update.ToolCallID == "" {
		return nil
	}
	call := g.tools[update.ToolCallID]
	if call == nil {
		call = &toolCall{at: at}
		g.tools[update.ToolCallID] = call
	}
	if update.Meta.Tool.Name != "" {
		call.name = update.Meta.Tool.Name
	}
	if update.Title != "" {
		call.title = update.Title
	}
	if update.Kind != "" {
		call.kind = update.Kind
	}
	if update.Status != "" {
		call.status = update.Status
	}
	var input map[string]any
	if json.Unmarshal(update.RawInput, &input) == nil && len(input) > 0 {
		call.input = input
	}
	if len(update.RawOutput) > 0 && string(update.RawOutput) != "null" {
		call.rawOutput = update.RawOutput
	}
	if call.path == "" && len(update.Locations) > 0 {
		call.path = update.Locations[0].Path
	}
	var items []acpContent
	if json.Unmarshal(update.Content, &items) == nil && len(items) > 0 {
		call.output, call.said = call.output[:0], false
		for _, item := range items {
			switch item.Type {
			case "diff":
				call.diff, call.oldText, call.newText = true, item.OldText, item.NewText
				if item.Path != "" {
					call.path = item.Path
				}
			case "content":
				var block acpContent
				call.said = true
				if json.Unmarshal(item.Content, &block) == nil && block.Text != "" {
					call.output = append(call.output, block.Text)
				}
			}
		}
	}
	ended := call.status == "completed" || call.status == "failed"
	if call.name == "todo_write" && call.status != "failed" {
		// The whole list follows, as a plan.
		if ended {
			delete(g.tools, update.ToolCallID)
		}
		return nil
	}
	edits := call.does() == "edit" || call.does() == "delete"
	var out [][]byte
	// A call is sent once it runs; an edit whose input does not say what it
	// changes once it has ended, with its diff.
	runs := call.status == "in_progress" || ended || len(call.input) > 0
	if !call.drawn && runs && (ended || !edits || call.tellsEdit()) {
		name, input := toolUse(call)
		compact, cut := chat.CompactValue(input, chat.ToolInputMax)
		out = append(out, g.say(update.ToolCallID, call.at, chat.Block{
			Type: "tool_use", ID: update.ToolCallID, Name: name, Input: compact, Truncated: cut,
		})...)
		call.drawn = true
	}
	if call.drawn && ended {
		output, failed := outputOf(call), call.failed()
		if call.name == "ask_user_question" {
			// Grok completes a question the person dismissed too.
			if said, answered := answers(call.rawOutput); answered {
				output = said
			} else {
				failed = true
			}
		}
		text, cut := chat.Truncate(output, chat.ToolResultMax)
		out = append(out, chat.UserEntry(update.ToolCallID+":result", at, []chat.Block{{
			Type: "tool_result", ToolUseID: update.ToolCallID, IsError: failed, Content: text, Truncated: cut,
		}})...)
		delete(g.tools, update.ToolCallID)
	}
	return out
}

// tellsEdit is whether the call's input alone says what it changes, so it can
// be shown while Grok asks to make it.
func (c *toolCall) tellsEdit() bool {
	_, replaces := c.input["new_string"].(string)
	_, writes := c.input["content"].(string)
	return field(c.input, "file_path") != "" && (replaces || writes)
}

// failed is whether the call failed, or the command it ran did: Grok
// completes a command that ran, whatever it exited with.
func (c *toolCall) failed() bool {
	var ran struct {
		ExitCode int `json:"exit_code"`
	}
	return c.status == "failed" || json.Unmarshal(c.rawOutput, &ran) == nil && ran.ExitCode != 0
}

// kinds are the ACP kinds of Grok's tools, whose first line gives none and
// is when the call is drawn.
var kinds = map[string]string{
	"run_terminal_command": "execute",
	"read_file":            "read",
	"search_replace":       "edit",
	"write":                "edit",
	"grep":                 "search",
	"list_dir":             "search",
}

// does is the ACP kind of what the call does.
func (c *toolCall) does() string {
	if kind := kinds[c.name]; kind != "" {
		return kind
	}
	return c.kind
}

// toolUse is a call as the chat knows it, by its ACP kind and its raw input:
// commands as `Bash`, reads as `Read`, edits as `Edit` (a `Write` for a new
// file), searches as `Grep` or `LS`, the web as `WebFetch` or `WebSearch`, a
// task list as `TodoWrite`, a subagent as `Task`, its questions as
// `AskUserQuestion`. Any other keeps its title.
func toolUse(call *toolCall) (string, map[string]any) {
	in := call.input
	if in == nil {
		in = map[string]any{}
	}
	path := field(in, "file_path", "target_file", "target_directory", "path", "filePath", "file")
	if path == "" {
		path = call.path
	}
	if todos, ok := in["todos"].([]any); ok {
		return "TodoWrite", map[string]any{"todos": todos}
	}
	if _, ok := in["subagent_type"]; ok || call.name == "spawn_subagent" {
		return "Task", in
	}
	if call.name == "ask_user_question" {
		return question(call.name, in)
	}
	switch call.does() {
	case "execute":
		command := field(in, "command", "cmd")
		if command == "" {
			command = call.title
		}
		return "Bash", map[string]any{"command": command, "description": in["description"]}
	case "read":
		return "Read", map[string]any{"file_path": path}
	case "edit":
		if call.diff && (call.oldText == nil || *call.oldText == "") {
			return "Write", map[string]any{"file_path": path, "content": call.newText}
		}
		if content, writes := in["content"].(string); writes && !call.diff {
			return "Write", map[string]any{"file_path": path, "content": content}
		}
		old, updated := field(in, "old_string", "oldString"), field(in, "new_string", "newString")
		if call.diff {
			old, updated = *call.oldText, call.newText
		}
		return "Edit", map[string]any{"file_path": path, "old_string": old, "new_string": updated}
	case "delete":
		return "Delete", map[string]any{"file_path": path}
	case "search":
		pattern := field(in, "pattern", "query", "regex", "glob_pattern")
		if pattern == "" {
			return "LS", map[string]any{"path": path}
		}
		return "Grep", map[string]any{"pattern": pattern, "path": path}
	case "fetch":
		if url := field(in, "url"); url != "" {
			return "WebFetch", map[string]any{"url": url}
		}
		return "WebSearch", map[string]any{"query": field(in, "query")}
	}
	name := call.title
	if name == "" {
		name = "tool"
	}
	return name, in
}

// numbered is how many options of Grok's picker have a digit to press.
const numbered = 9

// question is a question as the console asks it, answered with the keys of
// Grok's own picker (`questionPickerOf`); under its own name, which leaves it
// to the terminal, when an option has no key.
func question(name string, in map[string]any) (string, map[string]any) {
	asked, _ := in["questions"].([]any)
	questions := make([]any, 0, len(asked))
	for _, one := range asked {
		from, _ := one.(map[string]any)
		options, _ := from["options"].([]any)
		if len(options) > numbered {
			return name, in
		}
		questions = append(questions, map[string]any{
			"question": from["question"], "options": options, "multiSelect": from["multi_select"],
		})
	}
	if len(questions) == 0 {
		return name, in
	}
	return chat.QuestionTool, map[string]any{"questions": questions, "dialog": "grok"}
}

// answers is what the person answered a question with, as the console reads
// it: each question's picks and their own words, joined as Grok shows them.
// False for a question they dismissed.
func answers(raw json.RawMessage) (string, bool) {
	var output struct {
		UserAnswered struct {
			Answers []struct {
				Question string   `json:"question"`
				Picked   []string `json:"picked"`
				Typed    string   `json:"typed"`
			} `json:"answers"`
		} `json:"UserAnswered"`
	}
	if json.Unmarshal(raw, &output) != nil {
		return "", false
	}
	given := map[string]string{}
	for _, one := range output.UserAnswered.Answers {
		said := one.Picked
		if one.Typed != "" {
			said = append(said, one.Typed)
		}
		given[one.Question] = strings.Join(said, ", ")
	}
	return chat.AnswersText(given)
}

func field(in map[string]any, keys ...string) string {
	for _, key := range keys {
		if value, ok := in[key].(string); ok && value != "" {
			return value
		}
	}
	return ""
}

// outputOf is what a call returned: its text content, else its raw output
// (the text it holds, or the JSON itself), and nothing for a command that
// printed nothing.
func outputOf(call *toolCall) string {
	if len(call.output) > 0 {
		return strings.Join(call.output, "\n")
	}
	if len(call.rawOutput) == 0 {
		return ""
	}
	var text string
	if json.Unmarshal(call.rawOutput, &text) == nil {
		return text
	}
	var object map[string]any
	if json.Unmarshal(call.rawOutput, &object) == nil {
		if text := textIn(object); text != "" {
			return text
		}
		// Grok's own keep it one level in, under the outcome's name.
		for _, key := range slices.Sorted(maps.Keys(object)) {
			if inner, ok := object[key].(map[string]any); ok {
				if text := textIn(inner); text != "" {
					return text
				}
			}
		}
		if call.said {
			return ""
		}
	}
	return string(call.rawOutput)
}

func textIn(output map[string]any) string {
	return field(output, "tool_output_for_prompt", "output", "stdout", "content", "result", "text", "message")
}

// acpOf is a line's session update and when it was written: the update
// itself, or wrapped in a notification (`update`, or `params.update`).
func acpOf(raw []byte) (*acpUpdate, string) {
	var line map[string]json.RawMessage
	if json.Unmarshal(raw, &line) != nil {
		return nil, ""
	}
	at := stampOf(line)
	body := raw
	if inner, ok := line["update"]; ok {
		body = inner
	} else if params, ok := line["params"]; ok {
		var wrapped struct {
			Update json.RawMessage `json:"update"`
		}
		if json.Unmarshal(params, &wrapped) == nil && len(wrapped.Update) > 0 {
			body = wrapped.Update
		}
	}
	var update acpUpdate
	if json.Unmarshal(body, &update) != nil || update.SessionUpdate == "" {
		return nil, ""
	}
	if at == "" {
		var inner map[string]json.RawMessage
		if json.Unmarshal(body, &inner) == nil {
			at = stampOf(inner)
		}
	}
	return &update, at
}

// stampOf is when a line was written, as the chat reads a time, off the
// first field that holds one: RFC 3339 text, or Unix seconds, milliseconds or
// microseconds. "" when none does.
func stampOf(fields map[string]json.RawMessage) string {
	for _, key := range []string{"timestamp_us", "timestamp", "ts", "time", "createdAt", "created_at"} {
		raw, ok := fields[key]
		if !ok {
			continue
		}
		var text string
		if json.Unmarshal(raw, &text) == nil {
			if at, err := time.Parse(time.RFC3339Nano, text); err == nil {
				return at.UTC().Format(time.RFC3339Nano)
			}
			continue
		}
		var number float64
		if json.Unmarshal(raw, &number) == nil && number > 0 {
			switch {
			case number < 1e12:
				number *= 1000
			case number > 1e14:
				number /= 1000
			}
			return time.UnixMilli(int64(number)).UTC().Format(time.RFC3339Nano)
		}
	}
	return ""
}
