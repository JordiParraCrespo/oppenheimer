package antigravity

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

var (
	// commandExitedNonZero matches Antigravity's leading status line when a
	// shell command exits with a non-zero code (often recorded with
	// `status: "DONE"` and no top-level `exit_code`).
	commandExitedNonZero = regexp.MustCompile(`^Command exited with code ([1-9]\d*)\.(\r?\n|$)`)
	subagentConvID       = regexp.MustCompile(`"conversationId"\s*:\s*"([^"]+)"`)
)

// record is one line of Antigravity's `transcript_full.jsonl` (or `transcript.jsonl`).
type record struct {
	StepIndex       int          `json:"step_index"`
	Source          string       `json:"source"`
	Type            string       `json:"type"`
	Status          string       `json:"status"`
	CreatedAt       string       `json:"created_at"`
	Content         string       `json:"content"`
	Thinking        string       `json:"thinking"`
	Model           string       `json:"model"`
	InputTokens     int64        `json:"input_tokens"`
	CacheReadTokens int64        `json:"cache_read_tokens"`
	OutputTokens    int64        `json:"output_tokens"`
	Error           string       `json:"error"`
	ExitCode        int          `json:"exit_code"`
	ToolCalls       []toolCall   `json:"tool_calls"`
	Media           []attachment `json:"media"`
}

type toolCall struct {
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
}

type attachment struct {
	MimeType string `json:"mime_type"`
	URI      string `json:"uri"`
}

// reading reads one Antigravity transcript, from its start or from where a
// turn opens (OpensTurn), pairing tool calls from each `PLANNER_RESPONSE` with the `MODEL` result steps that
// follow in order.
type reading struct {
	home string
	// at is where the line being read starts in the file.
	at          int64
	seenPlanner bool
	// pending holds the emitted tool_use IDs for each queued tool call (one
	// slice per call, with multiple IDs for a batched `invoke_subagent`).
	pending [][]string
	// asked are the questions waiting for the person, by their call.
	asked map[string][]chat.Question
	// conversation is the id of the conversation read, from its file's path.
	conversation string
	// prompt is the step index of the last prompt, and open the id of the
	// step its turn stands on while agy has yet to answer it, "" for none:
	// a turn stopped, declined or failed there leaves no step (Quiet).
	prompt int
	open   string
	openAt string
	// last is the step index of the last line read, and retried the error of
	// the request agy is trying again, "" for none.
	last    int
	retried string
	// compacts is whether the last prompt was `/compact`, whose turn ends on
	// the checkpoint; one agy writes by itself is in the middle of a turn.
	compacts bool
	// paged is whether a page is read, not the chat view followed.
	paged bool
	// stopped is whether the turn stands on a call the person stopped. It ends
	// there if agy goes idle or takes another prompt, but agy may also answer
	// it and go on, so the end waits for which.
	stopped bool
	// dbAt is when the summary was last asked about the turn.
	dbAt time.Time
}

// Reads takes the conversation's id from its transcript's path
// (`brain/<id>/.system_generated/logs/<file>`).
func (c *reading) Reads(path string) {
	if id := conversationIDOf(path); id != "" {
		c.conversation = id
	}
}

// LineAt implements chat.LinePlacer.
func (c *reading) LineAt(at int64) { c.at = at }

// EndTurn implements chat.TurnEnder.
func (c *reading) EndTurn(next []byte) [][]byte {
	var prompt record
	if json.Unmarshal(next, &prompt) != nil {
		return nil
	}
	return c.endedBy(prompt, c.last, c.retried)
}

// endedBy is how the turn read ended when prompt is what follows it: agy says
// nothing of a turn stopped or failed until then. last and retried are as the
// turn's last line left them.
func (c *reading) endedBy(prompt record, last int, retried string) [][]byte {
	if c.stopped {
		return interrupted(c.open, c.openAt)
	}
	if c.open == "" {
		return nil
	}
	out := c.failure(last, prompt.StepIndex)
	if out == nil && retried != "" {
		// No error ended it, so the person did, between two tries.
		out = interrupted(c.open, c.openAt)
	}
	return out
}

func (c *reading) Line(raw []byte, max int) [][]byte {
	var step record
	if json.Unmarshal(raw, &step) != nil || step.Source == "" || step.Type == "" {
		return nil
	}
	id := "agy:" + strconv.Itoa(step.StepIndex)
	if step.StepIndex == 0 && c.at > 0 {
		id = "agy:line-" + strconv.FormatInt(c.at, 10)
	}

	last, retried := c.last, c.retried
	c.last, c.retried = step.StepIndex, ""

	switch {
	case !c.paged && step.Source == "SYSTEM" && step.Type == "ERROR_MESSAGE" && attempt.MatchString(step.Error):
		// agy tries again, so the turn goes on; its screen says so meanwhile.
		// A page has no screen beside it, so there each try is said.
		c.retried = step.Error
		return nil
	case step.typed():
		out := c.endedBy(step, last, retried)
		c.pending = nil
		c.seenPlanner = true
		c.prompt = step.StepIndex
		c.leaveOpen(id, step)
		c.compacts = strings.HasPrefix(userText(step.Content), "/compact")
		return append(out, c.userInput(id, step, max)...)
	case step.Source == "MODEL" && step.Type == "PLANNER_RESPONSE":
		c.pending = nil
		c.seenPlanner = true
		c.open, c.stopped = "", false
		out := c.plannerResponse(id, step, max)
		switch {
		case step.stopped():
			// Stopped mid-answer (Escape): agy writes no step after it, so
			// the turn ends here, as Claude Code's interruption ends one.
			c.pending = nil
			out = append(out, interrupted(id, step.CreatedAt)...)
		case step.Status == "ERROR" || len(step.ToolCalls) > 0:
			c.leaveOpen(id, step)
		}
		return out
	case step.Source == "MODEL":
		c.leaveOpen(id, step)
		out := c.toolResult(id, step, max)
		c.stopped = step.stopped() && len(c.pending) == 0
		return out
	case step.Source == "SYSTEM" && step.Type == "ERROR_MESSAGE":
		c.open, c.stopped = "", false
		return c.systemStep(id, step, max)
	case step.Source == "SYSTEM":
		if step.Type == "CHECKPOINT" && c.compacts {
			c.open, c.compacts = "", false
		}
		return c.systemStep(id, step, max)
	}
	return nil
}

// typed is whether the step is a prompt the person sent.
func (s record) typed() bool {
	return s.Source == "USER_EXPLICIT" && s.Type == "USER_INPUT"
}

// stopped is whether the person stopped agy in this step: 1.5 says so in its
// status, 1.6 fails a reply cut short with a cancelled context.
func (s record) stopped() bool {
	return s.Status == "CANCELED" || s.Status == "ERROR" && strings.HasPrefix(s.Error, "context canceled")
}

// leaveOpen notes that the turn stands on step, with agy still to answer it.
func (c *reading) leaveOpen(id string, step record) {
	c.open, c.openAt, c.dbAt, c.stopped = id, step.CreatedAt, time.Time{}, false
}

// Quiet ends a turn whose end agy never wrote: stopped before its first step,
// a tool declined, a model that failed. The chat would wait on that turn, and
// hold every message sent after it, until the next prompt typed in the
// terminal. agy's summary row says it is idle, and has taken that prompt; its
// database says whether it failed.
func (c *reading) Quiet(since time.Duration, _ int) [][]byte {
	if c.open == "" || c.conversation == "" || since < stopQuiet {
		return nil
	}
	if !c.dbAt.IsZero() && time.Since(c.dbAt) < summariesEvery {
		return nil
	}
	c.dbAt = time.Now()
	status, input, ok := summaryRun(c.home, c.conversation)
	if ok && status != idleStatus || !ok && !c.stopped && c.retried == "" {
		return nil
	}
	// agy 1.6 writes no index for a conversation's first prompt: it stays -1.
	if ok && input < c.prompt && c.prompt != 0 {
		return nil
	}
	id, retried := c.open, c.retried
	c.open, c.stopped, c.retried = "", false, ""
	if out := c.failure(c.last, math.MaxInt32); out != nil {
		return out
	}
	at := time.Now().Add(-since).UTC().Format(time.RFC3339)
	if !ok && retried != "" {
		return failed(id+":failed", at, retried)
	}
	// The step says when it began; agy last wrote when it ended.
	return interrupted(id, at)
}

func (*reading) Holds() bool { return false }

// interrupted is the line the chat reads as a turn the person stopped.
func interrupted(id, at string) [][]byte {
	encoded, err := json.Marshal(chat.Entry{
		Type: "user", UUID: id + ":interrupted", Timestamp: at,
		Message: chat.Message{Role: "user", Content: chat.Interrupted},
	})
	if err != nil {
		return nil
	}
	return [][]byte{encoded}
}

func (c *reading) userInput(id string, step record, max int) [][]byte {
	var blocks []chat.Block
	if text := userText(step.Content); text != "" {
		cut, truncated := chat.Truncate(text, chat.TextMax)
		blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
	}
	imagePaths := imagesOf(c.home, step.Media)
	for range imagePaths {
		blocks = append(blocks, chat.Block{Type: "image"})
	}
	if len(blocks) == 0 {
		return nil
	}
	entry := chat.Entry{
		Type: "user", UUID: id, Timestamp: step.CreatedAt,
		Message: chat.Message{Role: "user", Content: blocks},
	}
	return encodeWithMedia(entry, blocks, imagePaths, max)
}

func (c *reading) plannerResponse(id string, step record, max int) [][]byte {
	var blocks []chat.Block
	if strings.TrimSpace(step.Thinking) != "" {
		cut, truncated := chat.Truncate(step.Thinking, chat.ThinkingMax)
		blocks = append(blocks, chat.Block{Type: "thinking", Thinking: cut, Truncated: truncated})
	}
	if strings.TrimSpace(step.Content) != "" {
		cut, truncated := chat.Truncate(step.Content, chat.TextMax)
		blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
	}
	var groups []int
	for i, tc := range step.ToolCalls {
		callID := id + ":" + strconv.Itoa(i)
		if tc.Name == "invoke_subagent" {
			if batch := subagentBatch(tc.Args); len(batch) > 1 {
				for j, sub := range batch {
					subID := callID + ":" + strconv.Itoa(j)
					compact, cut := chat.CompactValue(subagentInput(sub), chat.ToolInputMax)
					blocks = append(blocks, chat.Block{
						Type: "tool_use", ID: subID, Name: "Task", Input: compact, Truncated: cut,
					})
				}
				groups = append(groups, len(batch))
				continue
			}
		}
		name, input := toolUse(tc.Name, tc.Args)
		if tc.Name == questionTool {
			if c.asked == nil {
				c.asked = map[string][]chat.Question{}
			}
			c.asked[callID] = questionsOf(tc.Args)
		}
		compact, cut := chat.CompactValue(input, chat.ToolInputMax)
		blocks = append(blocks, chat.Block{
			Type: "tool_use", ID: callID, Name: name, Input: compact, Truncated: cut,
		})
		groups = append(groups, 1)
	}
	if len(blocks) == 0 {
		return nil
	}
	var usage *chat.Usage
	if step.InputTokens > 0 || step.CacheReadTokens > 0 || step.OutputTokens > 0 {
		usage = &chat.Usage{
			InputTokens:          step.InputTokens,
			CacheReadInputTokens: step.CacheReadTokens,
			OutputTokens:         step.OutputTokens,
		}
	}
	makeEntry := func(part int, chunk []chat.Block) ([]byte, error) {
		entryID := id
		chunkUsage := usage
		if part > 0 {
			entryID = id + ":p" + strconv.Itoa(part)
			chunkUsage = nil
		}
		return json.Marshal(chat.Entry{
			Type: "assistant", UUID: entryID, Timestamp: step.CreatedAt,
			Message: chat.Message{Role: "assistant", Model: step.Model, Content: chunk, Usage: chunkUsage},
		})
	}
	entries, callIDs := packBlocks(blocks, makeEntry, max)
	offset := 0
	for _, size := range groups {
		end := min(offset+size, len(callIDs))
		c.pending = append(c.pending, callIDs[offset:end])
		offset = end
	}
	return entries
}

// packBlocks packs assistant blocks into one or more entries under max and
// returns the encoded entries along with each `tool_use` block's ID in call
// order (or "" for a single block that still exceeds max, occupying its FIFO
// slot so later results stay aligned while that result is dropped).
func packBlocks(
	blocks []chat.Block,
	makeEntry func(part int, chunk []chat.Block) ([]byte, error),
	max int,
) ([][]byte, []string) {
	if encoded, err := makeEntry(0, blocks); err == nil && (max <= 0 || len(encoded) <= max) {
		return [][]byte{encoded}, toolIDs(blocks, true)
	}
	var out [][]byte
	var callIDs []string
	for i, part := 0, 0; i < len(blocks); part++ {
		end := i + 1
		encoded, err := makeEntry(part, blocks[i:end])
		if err != nil {
			callIDs = append(callIDs, toolIDs(blocks[i:end], false)...)
			i = end
			continue
		}
		if max <= 0 || len(encoded) <= max {
			for end < len(blocks) {
				next, nextErr := makeEntry(part, blocks[i:end+1])
				if nextErr != nil || (max > 0 && len(next) > max) {
					break
				}
				encoded = next
				end++
			}
		}
		fits := max <= 0 || len(encoded) <= max
		callIDs = append(callIDs, toolIDs(blocks[i:end], fits)...)
		out = append(out, encoded)
		i = end
	}
	return out, callIDs
}

func toolIDs(blocks []chat.Block, emitted bool) []string {
	var ids []string
	for _, b := range blocks {
		if b.Type != "tool_use" {
			continue
		}
		if emitted {
			ids = append(ids, b.ID)
		} else {
			ids = append(ids, "")
		}
	}
	return ids
}

func (c *reading) toolResult(id string, step record, max int) [][]byte {
	var callIDs []string
	switch {
	case len(c.pending) > 0:
		callIDs = c.pending[0]
		c.pending = c.pending[1:]
	case !c.seenPlanner:
		// A ReadPage continuation (After > 0) starts mid-turn with a fresh
		// transcriber; emit the result rather than dropping it silently.
		callIDs = []string{id}
	default:
		return nil
	}

	text := cleanResult(step.Content)
	failed := resultFailed(step, text)
	if text == "" && step.Error != "" {
		text = step.Error
	}
	cut, truncated := chat.Truncate(text, chat.ToolResultMax)

	if len(callIDs) > 1 {
		convMatches := subagentConvID.FindAllStringSubmatch(text, -1)
		perChildMax := chat.ToolResultMax / len(callIDs)
		if perChildMax < 256 {
			perChildMax = 256
		}
		fallback, fallbackTruncated := chat.Truncate(text, perChildMax)
		blocks := make([]chat.Block, 0, len(callIDs))
		for j, cid := range callIDs {
			if cid == "" {
				continue
			}
			var content string
			var contentTruncated bool
			switch {
			case j < len(convMatches):
				content = `{"conversationId":` + strconv.Quote(convMatches[j][1]) + `}`
			case len(convMatches) == 0:
				content, contentTruncated = fallback, fallbackTruncated
			default:
				// Partial spawn: do not repeat earlier children's conversationId.
				content = step.Error
			}
			blocks = append(blocks, chat.Block{
				Type:      "tool_result",
				ToolUseID: cid,
				IsError:   failed,
				Content:   content,
				Truncated: contentTruncated,
			})
		}
		if len(blocks) == 0 {
			return nil
		}
		entry := chat.Entry{
			Type: "user", UUID: id, Timestamp: step.CreatedAt,
			Message: chat.Message{Role: "user", Content: blocks},
		}
		encoded, err := json.Marshal(entry)
		if err != nil {
			return nil
		}
		return [][]byte{encoded}
	}

	if len(callIDs) == 0 || callIDs[0] == "" {
		return nil
	}
	callID := callIDs[0]
	if questions, ok := c.asked[callID]; ok {
		delete(c.asked, callID)
		// Every question skipped is the person's Escape: dismissed.
		said, answered := answersOf(questions, text)
		if answered {
			text = said
			cut, truncated = chat.Truncate(text, chat.ToolResultMax)
		}
		failed = failed || !answered
	}

	imagePaths := imagesOf(c.home, step.Media)
	var images []chat.Image
	if len(imagePaths) > 0 {
		images = make([]chat.Image, len(imagePaths))
	}
	blocks := []chat.Block{{
		Type:      "tool_result",
		ToolUseID: callID,
		IsError:   failed,
		Content:   cut,
		Truncated: truncated,
		Images:    images,
	}}
	entry := chat.Entry{
		Type: "user", UUID: id, Timestamp: step.CreatedAt,
		Message: chat.Message{Role: "user", Content: blocks},
	}
	return encodeWithMedia(entry, blocks, imagePaths, max)
}

func resultFailed(step record, cleaned string) bool {
	return step.Status == "ERROR" || step.Status == "CANCELED" || step.Error != "" || step.ExitCode != 0 ||
		commandExitedNonZero.MatchString(cleaned)
}

func (*reading) systemStep(id string, step record, _ int) [][]byte {
	switch step.Type {
	case "CHECKPOINT":
		encoded, err := json.Marshal(chat.Entry{
			Type: "user", UUID: id, Timestamp: step.CreatedAt, IsCompactSummary: true,
			Message: chat.Message{Role: "user", Content: "compacted"},
		})
		if err != nil {
			return nil
		}
		return [][]byte{encoded}
	case "ERROR_MESSAGE":
		if strings.TrimSpace(step.Error) == "" {
			return nil
		}
		cut, truncated := chat.Truncate(step.Error, chat.TextMax)
		encoded, err := json.Marshal(chat.Entry{
			Type: "assistant", UUID: id, Timestamp: step.CreatedAt,
			Message: chat.Message{Role: "assistant", Content: []chat.Block{{Type: "text", Text: cut, Truncated: truncated}}},
		})
		if err != nil {
			return nil
		}
		return [][]byte{encoded}
	}
	return nil
}

// userText extracts what the person typed from Antigravity's wrapped
// `USER_INPUT` content (`<USER_REQUEST>\n...\n</USER_REQUEST>` followed by
// `<ADDITIONAL_METADATA>` and optional `<USER_SETTINGS_CHANGE>`). Requires the
// opening tag at the start and uses the last closing tag so prompts mentioning
// `<USER_REQUEST>` or `</USER_REQUEST>` in text or code fences stay intact.
func userText(content string) string {
	const openTag = "<USER_REQUEST>"
	const closeTag = "</USER_REQUEST>"
	trimmed := strings.TrimSpace(content)
	if !strings.HasPrefix(trimmed, openTag) {
		return trimmed
	}
	rest := trimmed[len(openTag):]
	if end := strings.LastIndex(rest, closeTag); end >= 0 {
		return strings.TrimSpace(rest[:end])
	}
	return strings.TrimSpace(rest)
}

// cleanResult strips the leading `Created At:` / `Completed At:` timestamp
// header lines Antigravity prepends to tool result content, and the
// `Duration:` that follows them for a call that took a while.
func cleanResult(content string) string {
	completed := false
	for {
		trimmed := strings.TrimLeft(content, "\r\n")
		done := strings.HasPrefix(trimmed, "Completed At:")
		if done || strings.HasPrefix(trimmed, "Created At:") || completed && strings.HasPrefix(trimmed, "Duration:") {
			completed = done
			idx := strings.IndexByte(trimmed, '\n')
			if idx < 0 {
				return ""
			}
			content = trimmed[idx+1:]
			continue
		}
		return strings.TrimSpace(trimmed)
	}
}
