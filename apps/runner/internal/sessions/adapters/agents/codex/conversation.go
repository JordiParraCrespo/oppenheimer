package codex

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Codex keeps each conversation as a "rollout", one JSON line per thing that
// happened, in `sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl` under its
// home. Nothing names it after the session (Codex picks its own id and is
// resumed with `resume --last`), so the session's rollout is the newest one
// whose first line, `session_meta`, was written in the session's directory,
// and written to since the session was created. A session's directory is its
// own and never reused, so that is this session's conversation, `/new`
// included.
//
// Each line is a `{timestamp, type, payload}`. What the chat reads:
// what the person typed, as `event_msg` `user_message` or, from Codex 0.167,
// as the `UserMessage` of an `event_msg` `item_completed` (the
// `response_item` user messages also carry the context Codex injects),
// `response_item`
// assistant messages, reasoning summaries, tool calls and their outputs,
// web searches, `turn_aborted` (a stopped turn), `compacted`, and
// `token_count`, whose context and plan windows become the chat's status.
const (
	// scanEvery is how often the rollouts are looked through again for
	// a newer one: a check reads the folder of each day since the session
	// began, and the chat is only waiting for `/new` here.
	scanEvery = 2 * time.Second
	// scanDays bounds how many days of folders a scan reads, for a
	// session that has been open a long while.
	scanDays = 31
	// headMax bounds the read of a rollout's first line, which carries
	// the instructions Codex started with.
	headMax = 1 << 20
)

// Conversations reads Codex's rollouts, under its `sessions/` folder.
type Conversations struct {
	sessions string
	// heads are the first lines of the rollouts read for subagents, kept
	// once read.
	heads *rolloutHeads
}

var _ chat.TurnCutter = Conversations{}

// New reads the rollouts in the `sessions/` folder at sessions.
func New(sessions string) Conversations {
	return Conversations{sessions: sessions, heads: newRolloutHeads()}
}

// Finder implements chat.Finder.
func (c Conversations) Finder(session domain.Session) (func() string, bool) {
	cwd := session.Cwd()
	if cwd == "" {
		return nil, false
	}
	scan := &rolloutScan{root: c.sessions, dirs: chat.SameDirectory(cwd), since: session.Created, heads: map[string]rolloutHead{}}
	return scan.find, true
}

// Transcriber implements chat.Transcriber.
func (Conversations) Transcriber() chat.Transcriber {
	return &chatReader{calls: map[string][]string{}, asked: map[string][]question{}}
}

// OpensTurn implements chat.TurnCutter, by the line Codex starts each turn
// with, ahead of the turn's model and the message that asked for it. A command
// left running by an earlier turn is then drawn again where it ends.
func (Conversations) OpensTurn(line, _ []byte) bool {
	if !bytes.Contains(line, []byte(`"task_started"`)) {
		return false
	}
	var opened struct {
		Type    string `json:"type"`
		Payload struct {
			Type string `json:"type"`
		} `json:"payload"`
	}
	return json.Unmarshal(line, &opened) == nil && opened.Type == "event_msg" && opened.Payload.Type == "task_started"
}

// rolloutScan finds one session's rollout, and remembers each rollout's
// directory once read, so a scan reads only the first line of a new file.
type rolloutScan struct {
	root  string
	dirs  map[string]bool
	since time.Time
	heads map[string]rolloutHead
	at    time.Time
	found string
}

func (s *rolloutScan) find() string {
	if !s.at.IsZero() && time.Since(s.at) < scanEvery {
		return s.found
	}
	now := time.Now()
	s.at = now
	from := s.since.Add(-24 * time.Hour)
	if earliest := now.AddDate(0, 0, -scanDays); from.Before(earliest) {
		from = earliest
	}
	var best string
	var bestAt time.Time
	// Codex names the day's folder by local time; a day either side covers a
	// session that crossed midnight or a clock that disagrees.
	for day := midnight(from); !day.After(now.Add(24 * time.Hour)); day = day.AddDate(0, 0, 1) {
		folder := filepath.Join(s.root, day.Format("2006"), day.Format("01"), day.Format("02"))
		entries, err := os.ReadDir(folder)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			name := entry.Name()
			if !strings.HasPrefix(name, "rollout-") || !strings.HasSuffix(name, ".jsonl") {
				continue
			}
			info, err := entry.Info()
			if err != nil || info.ModTime().Before(s.since) {
				continue
			}
			path := filepath.Join(folder, name)
			head, ok := s.heads[path]
			if !ok {
				if head, ok = headOf(path); ok {
					s.heads[path] = head
				}
			}
			// A subagent's rollout runs in the same directory, and is the
			// conversation's own, under it (`subagents.go`); Codex's
			// threads of its own run there too (`rolloutHead.persons`).
			if !ok || !head.persons() || !s.dirs[filepath.Clean(head.Cwd)] {
				continue
			}
			if best == "" || info.ModTime().After(bestAt) {
				best, bestAt = path, info.ModTime()
			}
		}
	}
	s.found = best
	return best
}

func midnight(t time.Time) time.Time {
	year, month, day := t.Date()
	return time.Date(year, month, day, 0, 0, 0, 0, t.Location())
}

// rolloutHead is a rollout's first line, its `session_meta`: where the
// conversation ran, its thread, and for a subagent's, the thread that
// started it and what it was named.
type rolloutHead struct {
	Cwd            string `json:"cwd"`
	ID             string `json:"id"`
	ParentThreadID string `json:"parent_thread_id"`
	// ForkedFromID is the thread whose history this one started with; ""
	// for one that started empty.
	ForkedFromID string `json:"forked_from_id"`
	// CLIVersion is the Codex that started the thread.
	CLIVersion string `json:"cli_version"`
	// Source is a string for a conversation of its own (`"cli"`, `"exec"`)
	// and an object for a subagent's (`{"subagent": {"thread_spawn": …}}`),
	// so it is read apart (spawn), and a string never fails the line.
	Source json.RawMessage `json:"source"`
	// ThreadSource is who the thread is for (`user`, `subagent`,
	// `guardian_review`, a feature's name), from Codex 0.167; "" before it.
	ThreadSource string `json:"thread_source"`
	// AttachedThread marks a fork Codex keeps under the conversation it was
	// forked from, never listed as one of its own.
	AttachedThread bool `json:"attached_thread"`
}

// threadSpawn is what a subagent's `source` says of the thread that started it.
type threadSpawn struct {
	ParentThreadID string `json:"parent_thread_id"`
	AgentPath      string `json:"agent_path"`
	AgentNickname  string `json:"agent_nickname"`
	AgentRole      string `json:"agent_role"`
}

// spawn is the thread that started this one and what it named it; nil for
// a conversation of its own.
func (h rolloutHead) spawn() *threadSpawn {
	var source struct {
		Subagent struct {
			ThreadSpawn *threadSpawn `json:"thread_spawn"`
		} `json:"subagent"`
	}
	if h.sourceIsClientName() || json.Unmarshal(h.Source, &source) != nil {
		return nil
	}
	return source.Subagent.ThreadSpawn
}

// parent is the thread that started this one; "" for a conversation of its own.
func (h rolloutHead) parent() string {
	if spawn := h.spawn(); spawn != nil && spawn.ParentThreadID != "" {
		return spawn.ParentThreadID
	}
	return h.ParentThreadID
}

// child is whether another thread started this one.
func (h rolloutHead) child() bool { return h.parent() != "" }

// sourceIsClientName is whether the thread's source is a client's name
// (`"cli"`, `"vscode"`, or none) rather than an object: a subagent's
// (`{"subagent": …}`), Codex's own (`{"internal": "guardian"}`) or a
// desktop app's (`{"custom": "atlas"}`).
func (h rolloutHead) sourceIsClientName() bool {
	return len(h.Source) == 0 || h.Source[0] != '{'
}

// persons is whether the thread is a conversation the person had in a
// terminal, as `codex resume` lists them: a client's source, for the user
// when it says, and not a fork kept under another thread. Unlike `codex
// resume`, it leaves out the desktop apps' threads, which no session runs.
// Codex writes threads of its own (an approval's review, a compaction, a
// memory consolidation) beside the person's, in the same directory and
// later, so without this the newest is one of them.
func (h rolloutHead) persons() bool {
	if h.child() || h.AttachedThread || (h.ThreadSource != "" && h.ThreadSource != "user") {
		return false
	}
	return h.sourceIsClientName()
}

// headOf is a rollout's `session_meta`, off its first line; false when
// that line is not one (yet).
func headOf(path string) (rolloutHead, bool) {
	file, err := os.Open(path) //nolint:gosec // a rollout under Codex's own sessions folder
	if err != nil {
		return rolloutHead{}, false
	}
	defer func() { _ = file.Close() }()
	scanner := bufio.NewScanner(io.LimitReader(file, headMax))
	scanner.Buffer(make([]byte, 64<<10), headMax)
	if !scanner.Scan() {
		return rolloutHead{}, false
	}
	var line struct {
		Type    string      `json:"type"`
		Payload rolloutHead `json:"payload"`
	}
	if json.Unmarshal(scanner.Bytes(), &line) != nil || line.Type != "session_meta" {
		return rolloutHead{}, false
	}
	return line.Payload, true
}

// rolloutLine is one line of a rollout, its payload read loosely: each type
// uses a few of these fields.
type rolloutLine struct {
	Timestamp string          `json:"timestamp"`
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
	Metadata  struct {
		// Compaction marks the summary a compaction wrote for the model, which
		// Codex shows nobody.
		Compaction bool `json:"compaction_output"`
	} `json:"metadata"`
}

type textPart struct {
	Type string `json:"type"`
	Text string `json:"text"`
	// ImageURL is an image's bytes, as a data URL.
	ImageURL string `json:"image_url"`
}

type rolloutPayload struct {
	Type      string          `json:"type"`
	Role      string          `json:"role"`
	Content   []textPart      `json:"content"`
	Summary   []textPart      `json:"summary"`
	Name      string          `json:"name"`
	Arguments string          `json:"arguments"`
	Input     string          `json:"input"`
	CallID    string          `json:"call_id"`
	ID        string          `json:"id"`
	Output    json.RawMessage `json:"output"`
	Action    *struct {
		Type    string   `json:"type"`
		Query   string   `json:"query"`
		URL     string   `json:"url"`
		Command []string `json:"command"`
	} `json:"action"`
	// Error is what a turn that failed ended on, on its `task_complete`.
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
	Message string   `json:"message"`
	Images  []string `json:"images"`
	// LocalImages are the paths of the images attached by path, which is how
	// Codex takes one pasted into its prompt.
	LocalImages []string `json:"local_images"`
	// Item is what an `item_completed` finished.
	Item *completedItem `json:"item"`
	// StartedAt is when that began, in milliseconds.
	StartedAt int64 `json:"started_at_ms"`
	Info      *struct {
		LastTokenUsage *struct {
			InputTokens  int64 `json:"input_tokens"`
			OutputTokens int64 `json:"output_tokens"`
			TotalTokens  int64 `json:"total_tokens"`
		} `json:"last_token_usage"`
		ModelContextWindow int64 `json:"model_context_window"`
	} `json:"info"`
	RateLimits *struct {
		Primary   *planWindow `json:"primary"`
		Secondary *planWindow `json:"secondary"`
	} `json:"rate_limits"`
}

// planWindow is one of the plan's usage windows as Codex reports it.
type planWindow struct {
	UsedPercent   float64 `json:"used_percent"`
	WindowMinutes int64   `json:"window_minutes"`
	ResetsAt      int64   `json:"resets_at"`
}

// chatReader reads one rollout, from its start or from where a turn opens
// (OpensTurn). It keeps the model the turn runs (`turn_context`), and the entries each call became, so its output
// lands on each.
type chatReader struct {
	model string
	// at is where the line being read starts in the file.
	at    int64
	calls map[string][]string
	// asked are the questions waiting for the person, by their call.
	asked map[string][]question
	// scripts are the `exec` calls still running, and those whose command
	// still is (`script.go`).
	scripts []*script
	// typed is the last thing the person typed, while nothing has followed
	// it in its turn, so a version that writes the message both ways shows it
	// once.
	typed string
	// sent are the images of the last user message written for the model, one
	// source each. Codex writes that line, with the images' bytes, just before
	// the one the chat shows, which has only their paths.
	sent []json.RawMessage
}

func (c *chatReader) Quiet(time.Duration, int) [][]byte { return nil }

func (c *chatReader) Holds() bool { return false }

// LineAt implements chat.LinePlacer.
func (c *chatReader) LineAt(at int64) { c.at = at }

func (c *chatReader) Line(raw []byte, max int) [][]byte {
	var line rolloutLine
	if json.Unmarshal(raw, &line) != nil {
		return nil
	}
	if line.Metadata.Compaction {
		return nil
	}
	if line.Type == "turn_context" {
		c.turn(line.Payload)
		return nil
	}
	var p rolloutPayload
	if json.Unmarshal(line.Payload, &p) != nil {
		return nil
	}
	id := "codex-" + strconv.FormatInt(c.at, 10)
	at := line.Timestamp
	if line.Type == "event_msg" && (p.Type == "user_message" || p.Type == "item_completed" && p.Item.typed()) {
		return c.typedIn(id, at, p, max)
	}
	if line.Type == "response_item" && p.Type == "message" && p.Role == "user" {
		c.sent = imagesOf(p.Content)
		return nil
	}
	entries := c.entries(id, at, line.Type, p)
	// A turn's start or end, or anything the chat shows bar the status, means
	// the same words typed again are a new message.
	event := line.Type == "event_msg"
	turn := event && (p.Type == "task_started" || p.Type == "task_complete")
	status := event && p.Type == "token_count"
	if turn || len(entries) > 0 && !status {
		c.typed = ""
	}
	return entries
}

// turn keeps the model a turn runs. Only that is read: `summary` is a word
// here and a list on a reasoning item, so rolloutPayload refuses the line.
func (c *chatReader) turn(payload json.RawMessage) {
	var turn struct {
		Model string `json:"model"`
	}
	if json.Unmarshal(payload, &turn) == nil && turn.Model != "" {
		c.model = turn.Model
	}
}

func (c *chatReader) entries(id, at, kind string, p rolloutPayload) [][]byte {
	switch kind {
	case "compacted":
		return chat.Encode(chat.Entry{
			Type: "user", UUID: id, Timestamp: at, IsCompactSummary: true,
			Message: chat.Message{Role: "user", Content: "compacted"},
		})
	case "event_msg":
		return c.event(id, at, p)
	case "response_item":
		return c.item(id, at, p)
	}
	return nil
}

func (c *chatReader) event(id, at string, p rolloutPayload) [][]byte {
	switch p.Type {
	case "item_completed":
		return c.ran(id, at, p.StartedAt, p.Item)
	case "task_complete":
		if p.Error == nil || p.Error.Message == "" {
			return nil
		}
		text, cut := chat.Truncate("**Error**: "+errorText(p.Error.Message), chat.TextMax)
		return c.say(id, at, chat.Block{Type: "text", Text: text, Truncated: cut})
	case "turn_aborted":
		return chat.Encode(chat.Entry{Type: "user", UUID: id, Timestamp: at, Message: chat.Message{Role: "user", Content: chat.Interrupted}})
	case "token_count":
		return statusEntry(p)
	}
	return nil
}

func (c *chatReader) item(id, at string, p rolloutPayload) [][]byte {
	switch p.Type {
	case "message":
		if p.Role != "assistant" {
			return nil
		}
		var parts []string
		for _, part := range p.Content {
			if part.Text != "" {
				parts = append(parts, part.Text)
			}
		}
		if len(parts) == 0 {
			return nil
		}
		text, cut := chat.Truncate(strings.Join(parts, "\n\n"), chat.TextMax)
		return c.say(id, at, chat.Block{Type: "text", Text: text, Truncated: cut})
	case "reasoning":
		var parts []string
		for _, part := range p.Summary {
			if part.Text != "" {
				parts = append(parts, part.Text)
			}
		}
		if len(parts) == 0 {
			return nil
		}
		text, cut := chat.Truncate(strings.Join(parts, "\n\n"), chat.ThinkingMax)
		return c.say(id, at, chat.Block{Type: "thinking", Thinking: text, Truncated: cut})
	case "function_call":
		var args map[string]any
		_ = json.Unmarshal([]byte(p.Arguments), &args)
		if p.Name == questionTool {
			return c.ask(id, at, p.CallID, p.Arguments)
		}
		return c.call(id, at, p.CallID, p.Name, args)
	case "custom_tool_call":
		if p.Name == scriptTool {
			return c.startScript(id, at, p.CallID, p.Input)
		}
		return c.call(id, at, p.CallID, p.Name, map[string]any{"input": p.Input})
	case "local_shell_call":
		var command []string
		if p.Action != nil {
			command = p.Action.Command
		}
		return c.call(id, at, p.CallID, "Bash", map[string]any{"command": commandText(command)})
	case "function_call_output", "custom_tool_call_output":
		text, failed := callOutput(p.Output)
		if script := c.script(p.CallID); script != nil {
			return c.endScript(at, script, text, failed)
		}
		if said, dismissed := c.answered(p.CallID, text); said != "" || dismissed {
			text, failed = said, dismissed
		}
		return c.result(at, p.CallID, text, failed)
	case "web_search_call":
		if p.Action == nil || (p.Action.Query == "" && p.Action.URL == "") {
			return nil
		}
		callID := p.ID
		if callID == "" {
			callID = id
		}
		name, input := "WebSearch", map[string]any{"query": p.Action.Query}
		if p.Action.Query == "" {
			name, input = "WebFetch", map[string]any{"url": p.Action.URL}
		}
		entries := c.call(id, at, callID, name, input)
		return append(entries, c.result(at, callID, "", false)...)
	}
	return nil
}

// imagesOf is the source of each image in a message for the model, nil for
// one it names some other way than by its bytes.
func imagesOf(content []textPart) []json.RawMessage {
	var images []json.RawMessage
	for _, part := range content {
		if part.Type == "input_image" {
			images = append(images, chat.DataURLImage(part.ImageURL))
		}
	}
	return images
}

// typedIn is the message the person typed, off either line Codex writes it as.
func (c *chatReader) typedIn(id, at string, p rolloutPayload, max int) [][]byte {
	if p.Type == "user_message" {
		return c.typedBy(id, at, p.Message, len(p.Images)+len(p.LocalImages), max)
	}
	var parts []string
	images := 0
	for _, part := range p.Item.Content {
		switch part.Type {
		case "text":
			parts = append(parts, part.Text)
		case "image", "local_image":
			images++
		}
	}
	return c.typedBy(id, at, strings.Join(parts, ""), images, max)
}

// typedBy is a message the person typed, with the images they attached; ""
// for the one just shown. The images are drawn only when the line for the
// model had as many, so one is never drawn as another.
func (c *chatReader) typedBy(id, at, message string, images, max int) [][]byte {
	if strings.TrimSpace(message) == "" && images == 0 {
		return nil
	}
	key := message + "\x00" + strconv.Itoa(images)
	if key == c.typed {
		return nil
	}
	c.typed = key
	sent := c.sent
	if len(sent) != images {
		sent = make([]json.RawMessage, images)
	}
	c.sent = nil
	blocks := []chat.Block{}
	if message != "" {
		text, cut := chat.Truncate(message, chat.TextMax)
		blocks = append(blocks, chat.Block{Type: "text", Text: text, Truncated: cut})
	}
	for _, source := range sent {
		blocks = append(blocks, chat.ImageBlock(source))
	}
	return chat.PromptEntry(id, at, blocks, max)
}

// errorText is an error in the words of the API that answered it, or as Codex
// wrote it: one it has no words for it writes as the JSON the API sent.
func errorText(message string) string {
	var sent struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal([]byte(message), &sent) == nil && sent.Error.Message != "" {
		return sent.Error.Message
	}
	return message
}

// say is one assistant entry.
func (c *chatReader) say(id, at string, blocks ...chat.Block) [][]byte {
	return chat.Encode(chat.Entry{
		Type: "assistant", UUID: id, Timestamp: at,
		Message: chat.Message{Role: "assistant", Model: c.model, Content: blocks},
	})
}

// call is a tool call as the chat knows it: one `tool_use`, or one per file
// for a patch that touches several. The ids are remembered for its output.
func (c *chatReader) call(id, at, callID, name string, args map[string]any) [][]byte {
	if callID == "" {
		callID = id
	}
	return c.use(id, at, callID, toolUses(name, args))
}

// use is a call as the `tool_use` blocks it becomes.
func (c *chatReader) use(id, at, callID string, uses []chat.ToolUse) [][]byte {
	blocks := make([]chat.Block, 0, len(uses))
	ids := make([]string, 0, len(uses))
	for n, use := range uses {
		useID := callID
		if n > 0 {
			useID = callID + "#" + strconv.Itoa(n+1)
		}
		input, cut := chat.CompactValue(use.Input, chat.ToolInputMax)
		blocks = append(blocks, chat.Block{Type: "tool_use", ID: useID, Name: use.Name, Input: input, Truncated: cut})
		ids = append(ids, useID)
	}
	c.calls[callID] = ids
	return c.say(id, at, blocks...)
}

// result is a call's output on each entry the call became, as `tool_result`
// on a user line, which is where the chat pairs it.
func (c *chatReader) result(at, callID, text string, failed bool) [][]byte {
	return c.resultAs(callID+":result", at, callID, text, failed)
}

func (c *chatReader) resultAs(id, at, callID, text string, failed bool) [][]byte {
	ids := c.calls[callID]
	if len(ids) == 0 {
		ids = []string{callID}
	}
	delete(c.calls, callID)
	content, cut := chat.Truncate(text, chat.ToolResultMax)
	blocks := make([]chat.Block, len(ids))
	for n, useID := range ids {
		blocks[n] = chat.Block{Type: "tool_result", ToolUseID: useID, IsError: failed, Content: content, Truncated: cut}
	}
	return chat.UserEntry(id, at, blocks)
}

// statusEntry is a token count as the chat's status entry (the shape of
// `transcript/status.go`, which Claude Code's status line fills): how full the
// context is, and the plan's windows, the 5-hour one and the weekly one by
// their length.
func statusEntry(p rolloutPayload) [][]byte {
	status := map[string]any{"type": chat.StatusEntryType}
	if info := p.Info; info != nil && info.LastTokenUsage != nil && info.ModelContextWindow > 0 {
		used := info.LastTokenUsage.TotalTokens
		if used == 0 {
			used = info.LastTokenUsage.InputTokens + info.LastTokenUsage.OutputTokens
		}
		status["context_window"] = map[string]any{
			"used_percentage":     min(100, float64(used)*100/float64(info.ModelContextWindow)),
			"context_window_size": info.ModelContextWindow,
		}
	}
	if limits := p.RateLimits; limits != nil {
		windows := map[string]any{}
		for n, window := range []*planWindow{limits.Primary, limits.Secondary} {
			if window == nil {
				continue
			}
			name := "five_hour"
			if window.WindowMinutes > 24*60 || (window.WindowMinutes == 0 && n == 1) {
				name = "seven_day"
			}
			limit := map[string]any{"used_percentage": window.UsedPercent}
			if window.ResetsAt > 0 {
				limit["resets_at"] = window.ResetsAt
			}
			windows[name] = limit
		}
		if len(windows) > 0 {
			status["rate_limits"] = windows
		}
	}
	if len(status) == 1 {
		return nil
	}
	encoded, err := json.Marshal(status)
	if err != nil {
		return nil
	}
	return [][]byte{encoded}
}

// toolUses is a Codex call as the chat knows it: its commands as `Bash`,
// its plan as `TodoWrite`, an image it looked at as `Read`, and a patch as
// an `Edit` per file it changes (a `Write` for a file it adds). Any other
// call keeps its name and its arguments.
func toolUses(name string, args map[string]any) []chat.ToolUse {
	switch name {
	case "shell", "container.exec", "local_shell":
		var command []string
		if parts, ok := args["command"].([]any); ok {
			for _, part := range parts {
				if word, ok := part.(string); ok {
					command = append(command, word)
				}
			}
		}
		return []chat.ToolUse{{Name: "Bash", Input: map[string]any{"command": commandText(command)}}}
	case "shell_command":
		return []chat.ToolUse{{Name: "Bash", Input: map[string]any{"command": args["command"]}}}
	case "exec_command":
		return []chat.ToolUse{{Name: "Bash", Input: map[string]any{"command": args["cmd"]}}}
	case "update_plan":
		var todos []any
		if plan, ok := args["plan"].([]any); ok {
			for _, raw := range plan {
				if step, ok := raw.(map[string]any); ok {
					todos = append(todos, map[string]any{"content": step["step"], "status": step["status"]})
				}
			}
		}
		return []chat.ToolUse{{Name: "TodoWrite", Input: map[string]any{"todos": todos}}}
	case "view_image":
		return []chat.ToolUse{{Name: "Read", Input: map[string]any{"file_path": args["path"]}}}
	case "apply_patch":
		patch, _ := args["input"].(string)
		if patch == "" {
			patch, _ = args["patch"].(string)
		}
		if files := chat.PatchUses(patch); len(files) > 0 {
			return files
		}
	}
	return []chat.ToolUse{{Name: name, Input: args}}
}

// commandText is a command Codex ran, as a person would type it: the
// script of a `bash -lc <script>`, else its words.
func commandText(command []string) string {
	if len(command) == 3 && (command[1] == "-lc" || command[1] == "-c") {
		switch filepath.Base(command[0]) {
		case "bash", "sh", "zsh":
			return command[2]
		}
	}
	return strings.Join(command, " ")
}

var exitCode = regexp.MustCompile(`(?m)^(?:Exit code|Process exited with code):? (-?\d+)`)

// callOutput is a call's output as text, and whether it failed: Codex
// writes it as plain text (a command's with its exit code and wall time
// ahead of `Output:`), as JSON text holding the output and its exit code, or
// as `{content, success}`, or a script's as a list of what it printed.
func callOutput(raw json.RawMessage) (string, bool) {
	var text string
	var items []textPart
	if json.Unmarshal(raw, &items) == nil {
		return scriptOutput(items)
	}
	if json.Unmarshal(raw, &text) != nil {
		var object struct {
			Content json.RawMessage `json:"content"`
			Success *bool           `json:"success"`
		}
		if json.Unmarshal(raw, &object) != nil {
			return "", false
		}
		text = contentText(object.Content)
		if object.Success != nil && !*object.Success {
			return text, true
		}
	}
	var wrapped struct {
		Output   *string `json:"output"`
		Metadata struct {
			ExitCode *int `json:"exit_code"`
		} `json:"metadata"`
	}
	if strings.HasPrefix(strings.TrimSpace(text), "{") && json.Unmarshal([]byte(text), &wrapped) == nil && wrapped.Output != nil {
		failed := wrapped.Metadata.ExitCode != nil && *wrapped.Metadata.ExitCode != 0
		return *wrapped.Output, failed
	}
	failed := false
	if match := exitCode.FindStringSubmatch(text); match != nil {
		failed = match[1] != "0"
	}
	if _, after, ok := strings.Cut(text, "\nOutput:\n"); ok {
		text = after
	}
	return text, failed
}

// contentText is a call's output given as content items, its text joined.
func contentText(raw json.RawMessage) string {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return text
	}
	var items []textPart
	if json.Unmarshal(raw, &items) != nil {
		return ""
	}
	return joinText(items)
}

func joinText(items []textPart) string {
	parts := make([]string, 0, len(items))
	for _, item := range items {
		if item.Text != "" {
			parts = append(parts, item.Text)
		}
	}
	return strings.Join(parts, "\n")
}
