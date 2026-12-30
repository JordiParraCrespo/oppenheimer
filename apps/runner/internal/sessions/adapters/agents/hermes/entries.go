package hermes

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// reading turns Hermes' rows into the chat's entries (`agents/claude/entries.go`'s
// shape), remembering what it needs from one row to the next.
type reading struct {
	// seen are the messages already shown, by what a compaction's copy
	// keeps of them, so each is shown once.
	seen map[string]bool
	// names are the tools of the calls made, by call id, for their replies.
	names map[string]string
}

func newReading() *reading {
	return &reading{seen: map[string]bool{}, names: map[string]string{}}
}

// copied is whether m is a copy of a message already shown, remembering it
// when it is not. Copies share role, content, time and call; a tool's reply
// and a compaction's summary are also one message by their `message_uid`,
// whatever a copy rewrote of them.
func (c *reading) copied(m message) bool {
	at := strconv.FormatFloat(m.at, 'f', -1, 64)
	keys := []string{strings.Join([]string{m.role, m.content, at, m.toolCallID, m.toolCalls, m.toolName}, "\x00")}
	if m.uid != "" && (m.role == "tool" || m.summary) {
		keys = append(keys, "uid\x00"+m.uid+"\x00"+at)
	}
	copied := false
	for _, key := range keys {
		copied = copied || c.seen[key]
		c.seen[key] = true
	}
	return copied
}

func (c *reading) entries(m message, max int) [][]byte {
	id := "hermes:" + strconv.FormatInt(m.id, 10)
	at := stamp(m.at)
	if !m.active && !m.compacted || !m.visible() && !m.interrupted || c.copied(m) {
		return nil
	}
	var out [][]byte
	if m.visible() {
		out = c.said(m, id, at)
	}
	if m.interrupted {
		out = append(out, chat.Encode(chat.Entry{
			Type: "user", UUID: id + ":interrupted", Timestamp: at,
			Message: chat.Message{Role: "user", Content: chat.Interrupted},
		})...)
	}
	kept := out[:0]
	for _, entry := range out {
		if max <= 0 || len(entry) <= max {
			kept = append(kept, entry)
		}
	}
	return kept
}

// said is what a row the chat shows says, as the chat's entries.
func (c *reading) said(m message, id, at string) [][]byte {
	switch m.role {
	case "user":
		text := textOf(m.content)
		if strings.TrimSpace(text) == "" {
			return nil
		}
		clipped, cut := chat.Truncate(text, chat.TextMax)
		return chat.UserEntry(id, at, []chat.Block{{Type: "text", Text: clipped, Truncated: cut}})
	case "assistant":
		var blocks []chat.Block
		if strings.TrimSpace(m.reasoning) != "" {
			thought, _ := chat.Truncate(m.reasoning, chat.TextMax)
			blocks = append(blocks, chat.Block{Type: "thinking", Thinking: thought})
		}
		text := textOf(m.content)
		if m.failure != "" {
			// Its own words say only that the message was not processed.
			text = strings.TrimSpace(text + "\n\n**Error**: " + m.failure)
		}
		if strings.TrimSpace(text) != "" {
			clipped, cut := chat.Truncate(text, chat.TextMax)
			blocks = append(blocks, chat.Block{Type: "text", Text: clipped, Truncated: cut})
		}
		blocks = append(blocks, c.calls(m)...)
		if len(blocks) == 0 {
			return nil
		}
		return chat.Encode(chat.Entry{Type: "assistant", UUID: id, Timestamp: at, Message: chat.Message{Role: "assistant", Content: blocks}})
	case "tool":
		callID := m.toolCallID
		if callID == "" {
			return nil
		}
		text := textOf(m.content)
		output, isError := outputOf(text), failed(text)
		if c.names[callID] == questionCall {
			if said, ok := answersOf(text); ok {
				output = said
			}
			isError = isError || dismissed(text)
		}
		content, cut := chat.Truncate(output, chat.ToolResultMax)
		return chat.UserEntry(id, at, []chat.Block{{
			Type: "tool_result", ToolUseID: callID, IsError: isError, Content: content, Truncated: cut,
		}})
	}
	return nil
}

// calls are an assistant row's tool calls as `tool_use` blocks.
func (c *reading) calls(m message) []chat.Block {
	if m.toolCalls == "" {
		return nil
	}
	var calls []struct {
		ID       string `json:"id"`
		Function struct {
			Name      string `json:"name"`
			Arguments string `json:"arguments"`
		} `json:"function"`
	}
	if json.Unmarshal([]byte(m.toolCalls), &calls) != nil {
		return nil
	}
	var blocks []chat.Block
	for _, call := range calls {
		args := map[string]any{}
		if call.Function.Arguments != "" {
			_ = json.Unmarshal([]byte(call.Function.Arguments), &args)
		}
		c.names[call.ID] = call.Function.Name
		for n, use := range toolUses(call.Function.Name, args) {
			useID := call.ID
			if n > 0 {
				useID = call.ID + "#" + strconv.Itoa(n+1)
			}
			input, cut := chat.CompactValue(use.Input, chat.ToolInputMax)
			blocks = append(blocks, chat.Block{Type: "tool_use", ID: useID, Name: use.Name, Input: input, Truncated: cut})
		}
	}
	return blocks
}

// toolUses is a Hermes call as the chat knows it: its commands as `Bash`,
// its file reads, writes and replacements as `Read`, `Write` and `Edit`, a
// patch as an `Edit` per file (Codex's format, which Hermes' `patch` takes
// in its `patch` mode), its searches as `Grep` and `WebSearch`, its task
// list as `TodoWrite`, and a question the console can answer as
// `AskUserQuestion` (`question.go`). Any other call keeps its name and its
// arguments. Read off hermes-agent's tool schemas (`tools/`).
func toolUses(name string, args map[string]any) []chat.ToolUse {
	switch name {
	case questionCall:
		if input, ok := questionInput(args); ok {
			return []chat.ToolUse{{Name: chat.QuestionTool, Input: input}}
		}
	case "terminal":
		return []chat.ToolUse{{Name: "Bash", Input: map[string]any{"command": args["command"]}}}
	case "read_file":
		input := map[string]any{"file_path": args["path"]}
		for _, key := range []string{"offset", "limit"} {
			if value, ok := args[key]; ok {
				input[key] = value
			}
		}
		return []chat.ToolUse{{Name: "Read", Input: input}}
	case "write_file":
		return []chat.ToolUse{{Name: "Write", Input: map[string]any{"file_path": args["path"], "content": args["content"]}}}
	case "patch":
		if patch, _ := args["patch"].(string); patch != "" {
			if files := chat.PatchUses(patch); len(files) > 0 {
				return files
			}
		}
		return []chat.ToolUse{{Name: "Edit", Input: map[string]any{
			"file_path": args["path"], "old_string": args["old_string"], "new_string": args["new_string"],
			"replace_all": args["replace_all"],
		}}}
	case "search_files":
		return []chat.ToolUse{{Name: "Grep", Input: map[string]any{"pattern": args["pattern"], "path": args["path"], "glob": args["file_glob"]}}}
	case "todo", "todo_list":
		return []chat.ToolUse{{Name: "TodoWrite", Input: map[string]any{"todos": args["todos"]}}}
	case "web_search":
		return []chat.ToolUse{{Name: "WebSearch", Input: map[string]any{"query": args["query"]}}}
	}
	return []chat.ToolUse{{Name: name, Input: args}}
}

// textOf is a row's content as text: Hermes keeps a message with images
// as a JSON list of OpenAI's parts, whose text parts are its words.
func textOf(content string) string {
	trimmed := strings.TrimSpace(content)
	if !strings.HasPrefix(trimmed, "[") {
		return content
	}
	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal([]byte(trimmed), &parts) != nil {
		return content
	}
	texts := make([]string, 0, len(parts))
	for _, part := range parts {
		if part.Type == "text" && part.Text != "" {
			texts = append(texts, part.Text)
		}
	}
	return strings.Join(texts, "\n")
}

// failed is a tool's reply that says it failed: Hermes' tools answer
// JSON, with an `error` when they did not do what they were asked, and its
// terminal with the command's `exit_code`.
func failed(text string) bool {
	var reply struct {
		Error    any   `json:"error"`
		Success  *bool `json:"success"`
		ExitCode *int  `json:"exit_code"`
	}
	text = strings.TrimSpace(text)
	if json.Unmarshal([]byte(text), &reply) != nil {
		return notRun(text)
	}
	if (reply.Success != nil && !*reply.Success) || (reply.ExitCode != nil && *reply.ExitCode != 0) {
		return true
	}
	switch e := reply.Error.(type) {
	case nil:
		return false
	case string:
		return e != ""
	default:
		return true
	}
}

// notRun is a reply Hermes wrote in a tool's place, as plain text: a call
// skipped, cut off or timed out (`agent/tool_executor.py`).
func notRun(text string) bool {
	for _, start := range []string{
		"[Tool execution skipped", "[Tool execution cancelled", "[Tool execution interrupted",
		"Tool execution cancelled.", "Error executing ",
	} {
		if strings.HasPrefix(text, start) {
			return true
		}
	}
	return false
}

// outputOf is a tool's reply as the chat shows a result: its terminal's
// `output` and `error` as text, a command's output as a person would read it;
// any other reply as it came. Of a command it did not run, what it says of that
// to the person, not to the model.
func outputOf(text string) string {
	var reply struct {
		Output  *string `json:"output"`
		Error   string  `json:"error"`
		Status  string  `json:"status"`
		Summary string  `json:"user_summary"`
	}
	if json.Unmarshal([]byte(strings.TrimSpace(text)), &reply) != nil || reply.Output == nil {
		return text
	}
	if reply.Status == "blocked" && reply.Summary != "" {
		return reply.Summary
	}
	return strings.TrimSpace(strings.Join([]string{*reply.Output, reply.Error}, "\n"))
}

// stamp is a time Hermes keeps in Unix seconds as the chat reads one.
func stamp(seconds float64) string {
	if seconds <= 0 {
		return ""
	}
	return time.UnixMilli(int64(seconds * 1000)).UTC().Format(time.RFC3339Nano)
}
