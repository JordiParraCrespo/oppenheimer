package transcript

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	// The SQLite driver, for the summaries fallback (read only).
	_ "modernc.org/sqlite"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Antigravity (`agy`) keeps each conversation under
// `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/`
// as `transcript_full.jsonl` (and its truncated companion `transcript.jsonl`),
// one JSON step per line, appended as each step completes. The workspace to
// active-conversation map is kept in `cache/last_conversations.json` (used for
// both interactive conversations and `--prompt-interactive`, whose row in
// `conversation_summaries.db` carries an empty `workspace_uris` in agy 1.5.20),
// with `conversation_summaries.db` as a read-only fallback when
// `last_conversations.json` has no match yet.
//
// The transcript format is Antigravity's own and undocumented beyond its
// bundled skills; this reads agy 1.5.20's files, verified on real sessions.
// Tool calls appear on `PLANNER_RESPONSE` steps without explicit call IDs, and
// their results follow in order as subsequent `MODEL` steps (`GENERIC`,
// `VIEW_FILE`, `CODE_ACTION`, `RUN_COMMAND`, etc.), so the transcriber assigns
// synthetic IDs (`agy:<step>:<index>`) and pairs each result off a FIFO queue
// cleared on every `USER_INPUT` or new `PLANNER_RESPONSE`.
const (
	// antigravityDBEvery bounds how often the SQLite summaries fallback is
	// queried when `last_conversations.json` does not match yet.
	antigravityDBEvery = 2 * time.Second
	// antigravityMapMax bounds `cache/last_conversations.json` before reading.
	antigravityMapMax = 4 << 20
	// antigravityImageMax bounds one image file read for a chat preview.
	antigravityImageMax = 32 << 20
	// antigravitySummaryLimit bounds how many recent summaries the fallback inspects.
	antigravitySummaryLimit = 50
	// antigravityStopQuiet is how long the transcript stays still on a
	// prompt with no answer before its summary is asked whether agy stopped.
	antigravityStopQuiet = 2 * time.Second
	// antigravityIdle is the run status agy's summary row holds while it waits for the person.
	antigravityIdle = "CASCADE_RUN_STATUS_IDLE"
)

// antigravitySource reads Antigravity conversations under `~/.gemini/antigravity-cli`.
type antigravitySource struct {
	home string
}

func (a antigravitySource) Finder(session domain.Session) (func() string, bool) {
	cwd := session.Cwd()
	if cwd == "" || a.home == "" {
		return nil, false
	}
	scan := &antigravityScan{
		home:  a.home,
		dirs:  chat.SameDirectory(cwd),
		since: session.Created,
	}
	return scan.find, true
}

func (a antigravitySource) Transcriber() chat.Transcriber {
	return &antigravityChat{home: a.home, asked: -1}
}

type antigravityScan struct {
	home    string
	dirs    map[string]bool
	since   time.Time
	dbAt    time.Time
	dbFound string
}

func (s *antigravityScan) find() string {
	if path := agyLastConversation(s.home, s.dirs, s.since); path != "" {
		return path
	}
	if !s.dbAt.IsZero() && time.Since(s.dbAt) < antigravityDBEvery {
		return s.dbFound
	}
	s.dbAt = time.Now()
	s.dbFound = agySummaryConversation(s.home, s.dirs, s.since)
	return s.dbFound
}

// agyTranscriptPick selects the newest valid Antigravity transcript written at
// or after since across candidate conversation IDs, breaking ties by path.
type agyTranscriptPick struct {
	home  string
	since time.Time
	path  string
	at    time.Time
}

func (p *agyTranscriptPick) consider(id string) {
	candidate, mod, ok := agyTranscriptFile(p.home, id, p.since)
	if !ok {
		return
	}
	if p.path == "" || mod.After(p.at) || (mod.Equal(p.at) && candidate < p.path) {
		p.path, p.at = candidate, mod
	}
}

// agyLastConversation reads `cache/last_conversations.json` (`cwd -> id`) and
// returns the newest matching transcript written at or after since, or "".
func agyLastConversation(home string, dirs map[string]bool, since time.Time) string {
	path := filepath.Join(home, "cache", "last_conversations.json")
	raw, ok := readBoundedFile(path, antigravityMapMax)
	if !ok {
		return ""
	}
	var mapping map[string]string
	if json.Unmarshal(raw, &mapping) != nil {
		return ""
	}
	pick := agyTranscriptPick{home: home, since: since}
	for dir, id := range mapping {
		if agyMatchesDir(dir, dirs) {
			pick.consider(id)
		}
	}
	return pick.path
}

func agyMatchesDir(dir string, dirs map[string]bool) bool {
	if dirs[filepath.Clean(dir)] {
		return true
	}
	if resolved, err := filepath.EvalSymlinks(dir); err == nil && dirs[resolved] {
		return true
	}
	return false
}

// agyTranscriptFile returns the conversation's transcript path (preferring
// `transcript_full.jsonl`, falling back to `transcript.jsonl`) when it exists
// as a regular file written at or after since.
func agyTranscriptFile(home, id string, since time.Time) (string, time.Time, bool) {
	if !chat.ConversationPattern.MatchString(id) {
		return "", time.Time{}, false
	}
	logsDir := filepath.Join(home, "brain", id, ".system_generated", "logs")
	for _, name := range []string{"transcript_full.jsonl", "transcript.jsonl"} {
		path := filepath.Join(logsDir, name)
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() || info.ModTime().Before(since) {
			continue
		}
		return path, info.ModTime(), true
	}
	return "", time.Time{}, false
}

// agySummaryConversation queries `conversation_summaries.db` read-only as a
// fallback when `last_conversations.json` has not recorded the conversation.
// Subagent conversations (`parent_conversation_id != ""` or `nesting_depth > 0`)
// are excluded so a session never follows a child agent's transcript.
func agySummaryConversation(home string, dirs map[string]bool, since time.Time) string {
	db, ok := agyOpenSummaries(home)
	if !ok {
		return ""
	}
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	cols := agyTableColumns(ctx, db)
	if !cols["conversation_id"] || !cols["workspace_uris"] {
		return ""
	}
	query := "SELECT conversation_id, workspace_uris FROM conversation_summaries"
	if cols["parent_conversation_id"] && cols["nesting_depth"] {
		query += " WHERE parent_conversation_id = '' AND nesting_depth = 0"
	} else if cols["parent_conversation_id"] {
		query += " WHERE parent_conversation_id = ''"
	}
	if cols["last_modified_time"] {
		query += " ORDER BY last_modified_time DESC"
	}
	query += " LIMIT ?"

	rows, err := db.QueryContext(ctx, query, antigravitySummaryLimit)
	if err != nil {
		return ""
	}
	defer func() { _ = rows.Close() }()

	pick := agyTranscriptPick{home: home, since: since}
	for rows.Next() {
		var id, urisRaw string
		if rows.Scan(&id, &urisRaw) != nil || urisRaw == "" {
			continue
		}
		if agyWorkspaceURIsMatch(urisRaw, dirs) {
			pick.consider(id)
		}
	}
	return pick.path
}

// agyOpenSummaries opens `conversation_summaries.db` read-only.
func agyOpenSummaries(home string) (*sql.DB, bool) {
	dbPath := filepath.Join(home, "conversation_summaries.db")
	if _, err := os.Stat(dbPath); err != nil {
		return nil, false
	}
	dsn := (&url.URL{
		Scheme:   "file",
		Path:     dbPath,
		RawQuery: "mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)",
	}).String()
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, false
	}
	return db, true
}

// agySummaryRun reads one conversation's run status (`CASCADE_RUN_STATUS_*`)
// and the step index of the last prompt it took, off its summary row.
func agySummaryRun(home, conversation string) (string, int, bool) {
	db, ok := agyOpenSummaries(home)
	if !ok {
		return "", 0, false
	}
	defer func() { _ = db.Close() }()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	cols := agyTableColumns(ctx, db)
	if !cols["status"] || !cols["last_user_input_step_index"] {
		return "", 0, false
	}
	var status string
	var input int
	err := db.QueryRowContext(ctx,
		"SELECT status, last_user_input_step_index FROM conversation_summaries WHERE conversation_id = ?",
		conversation,
	).Scan(&status, &input)
	if err != nil {
		return "", 0, false
	}
	return status, input, true
}

func agyTableColumns(ctx context.Context, db *sql.DB) map[string]bool {
	rows, err := db.QueryContext(ctx, "PRAGMA table_info(conversation_summaries)")
	if err != nil {
		return nil
	}
	defer func() { _ = rows.Close() }()
	cols := map[string]bool{}
	for rows.Next() {
		var cid int
		var name, typ string
		var notNull int
		var dflt sql.NullString
		var pk int
		if rows.Scan(&cid, &name, &typ, &notNull, &dflt, &pk) == nil {
			cols[name] = true
		}
	}
	return cols
}

func agyWorkspaceURIsMatch(urisRaw string, dirs map[string]bool) bool {
	var uris []string
	if json.Unmarshal([]byte(urisRaw), &uris) != nil {
		return false
	}
	for _, raw := range uris {
		dir := agyURIPath(raw)
		if dir != "" && agyMatchesDir(dir, dirs) {
			return true
		}
	}
	return false
}

func agyURIPath(raw string) string {
	if strings.HasPrefix(raw, "file://") {
		parsed, err := url.Parse(raw)
		if err != nil || parsed.Path == "" {
			return ""
		}
		return filepath.FromSlash(parsed.Path)
	}
	return raw
}

// agyStep is one line of Antigravity's `transcript_full.jsonl` (or `transcript.jsonl`).
type agyStep struct {
	StepIndex       int           `json:"step_index"`
	Source          string        `json:"source"`
	Type            string        `json:"type"`
	Status          string        `json:"status"`
	CreatedAt       string        `json:"created_at"`
	Content         string        `json:"content"`
	Thinking        string        `json:"thinking"`
	Model           string        `json:"model"`
	InputTokens     int64         `json:"input_tokens"`
	CacheReadTokens int64         `json:"cache_read_tokens"`
	OutputTokens    int64         `json:"output_tokens"`
	Error           string        `json:"error"`
	ToolCalls       []agyToolCall `json:"tool_calls"`
	Media           []agyMedia    `json:"media"`
}

type agyToolCall struct {
	Name string         `json:"name"`
	Args map[string]any `json:"args"`
}

type agyMedia struct {
	MimeType string `json:"mime_type"`
	URI      string `json:"uri"`
}

// antigravityChat reads one Antigravity transcript from its start, pairing
// tool calls from each `PLANNER_RESPONSE` with the `MODEL` result steps that
// follow in order.
type antigravityChat struct {
	home        string
	lines       int
	seenPlanner bool
	pending     []string
	// conversation is the id of the conversation read, from its file's path.
	conversation string
	// asked is the step index of a prompt nothing has answered yet, -1 for
	// none: the person may have stopped agy before it wrote a step, which
	// its transcript never records (`quiet`).
	asked   int
	askedAt string
	// dbAt is when the summary was last asked about the prompt.
	dbAt time.Time
}

// reads takes the conversation's id from its transcript's path
// (`brain/<id>/.system_generated/logs/<file>`).
func (c *antigravityChat) Reads(path string) {
	id := filepath.Base(filepath.Dir(filepath.Dir(filepath.Dir(path))))
	if chat.ConversationPattern.MatchString(id) {
		c.conversation = id
	}
}

func (c *antigravityChat) Line(raw []byte, max int) [][]byte {
	c.lines++
	var step agyStep
	if json.Unmarshal(raw, &step) != nil || step.Source == "" || step.Type == "" {
		return nil
	}
	id := "agy:" + strconv.Itoa(step.StepIndex)
	if step.StepIndex == 0 && c.lines > 1 {
		id = "agy:line-" + strconv.Itoa(c.lines)
	}

	if step.Source == "USER_EXPLICIT" && step.Type == "USER_INPUT" {
		c.asked, c.askedAt, c.dbAt = step.StepIndex, step.CreatedAt, time.Time{}
	} else if step.Source != "SYSTEM" || step.Type != "SYSTEM_MESSAGE" {
		// A system message the chat does not draw answers nothing.
		c.asked = -1
	}

	switch {
	case step.Source == "USER_EXPLICIT" && step.Type == "USER_INPUT":
		c.pending = nil
		c.seenPlanner = true
		return c.userInput(id, step, max)
	case step.Source == "MODEL" && step.Type == "PLANNER_RESPONSE":
		c.pending = nil
		c.seenPlanner = true
		out := c.plannerResponse(id, step, max)
		if step.Status == "CANCELED" {
			// Stopped mid-answer (Escape): agy writes no step after it, so
			// the turn ends here, as Claude Code's interruption ends one.
			c.pending = nil
			out = append(out, agyInterrupted(id, step.CreatedAt)...)
		}
		return out
	case step.Source == "MODEL":
		return c.toolResult(id, step, max)
	case step.Source == "SYSTEM":
		return c.systemStep(id, step, max)
	}
	return nil
}

// quiet ends a turn the person stopped before agy wrote any step of it: the
// transcript then ends on the prompt, and the chat would wait on that turn,
// and hold every message sent after it, until the next prompt typed in the
// terminal. agy's summary row says it is idle, and has taken that prompt.
func (c *antigravityChat) Quiet(since time.Duration, _ int) [][]byte {
	if c.asked < 0 || c.conversation == "" || since < antigravityStopQuiet {
		return nil
	}
	if !c.dbAt.IsZero() && time.Since(c.dbAt) < antigravityDBEvery {
		return nil
	}
	c.dbAt = time.Now()
	status, input, ok := agySummaryRun(c.home, c.conversation)
	if !ok || status != antigravityIdle || input < c.asked {
		return nil
	}
	id := "agy:" + strconv.Itoa(c.asked)
	c.asked = -1
	return agyInterrupted(id, c.askedAt)
}

func (*antigravityChat) Holds() bool { return false }

// agyInterrupted is the line the chat reads as a turn the person stopped.
func agyInterrupted(id, at string) [][]byte {
	encoded, err := json.Marshal(chat.Entry{
		Type: "user", UUID: id + ":interrupted", Timestamp: at,
		Message: chat.Message{Role: "user", Content: chat.Interrupted},
	})
	if err != nil {
		return nil
	}
	return [][]byte{encoded}
}

func (c *antigravityChat) userInput(id string, step agyStep, max int) [][]byte {
	var blocks []chat.Block
	if text := agyUserText(step.Content); text != "" {
		cut, truncated := chat.Truncate(text, chat.TextMax)
		blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
	}
	imagePaths := agyImagePaths(c.home, step.Media)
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
	return agyEncodeWithMedia(entry, blocks, imagePaths, max)
}

func (c *antigravityChat) plannerResponse(id string, step agyStep, max int) [][]byte {
	var blocks []chat.Block
	if strings.TrimSpace(step.Thinking) != "" {
		cut, truncated := chat.Truncate(step.Thinking, chat.ThinkingMax)
		blocks = append(blocks, chat.Block{Type: "thinking", Thinking: cut, Truncated: truncated})
	}
	if strings.TrimSpace(step.Content) != "" {
		cut, truncated := chat.Truncate(step.Content, chat.TextMax)
		blocks = append(blocks, chat.Block{Type: "text", Text: cut, Truncated: truncated})
	}
	for i, tc := range step.ToolCalls {
		callID := id + ":" + strconv.Itoa(i)
		name, input := agyTool(tc.Name, tc.Args)
		compact, cut := chat.CompactValue(input, chat.ToolInputMax)
		blocks = append(blocks, chat.Block{
			Type: "tool_use", ID: callID, Name: name, Input: compact, Truncated: cut,
		})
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
	entries, callIDs := agyPackBlocks(blocks, makeEntry, max)
	c.pending = append(c.pending, callIDs...)
	return entries
}

// agyPackBlocks packs assistant blocks into one or more entries under max and
// returns the encoded entries along with each `tool_use` block's ID in call
// order (or "" for a single block that still exceeds max, occupying its FIFO
// slot so later results stay aligned while that result is dropped).
func agyPackBlocks(
	blocks []chat.Block,
	makeEntry func(part int, chunk []chat.Block) ([]byte, error),
	max int,
) ([][]byte, []string) {
	if encoded, err := makeEntry(0, blocks); err == nil && (max <= 0 || len(encoded) <= max) {
		return [][]byte{encoded}, agyToolIDs(blocks, true)
	}
	var out [][]byte
	var callIDs []string
	for i, part := 0, 0; i < len(blocks); part++ {
		end := i + 1
		encoded, err := makeEntry(part, blocks[i:end])
		if err != nil {
			callIDs = append(callIDs, agyToolIDs(blocks[i:end], false)...)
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
		callIDs = append(callIDs, agyToolIDs(blocks[i:end], fits)...)
		out = append(out, encoded)
		i = end
	}
	return out, callIDs
}

func agyToolIDs(blocks []chat.Block, emitted bool) []string {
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

func (c *antigravityChat) toolResult(id string, step agyStep, max int) [][]byte {
	var callID string
	switch {
	case len(c.pending) > 0:
		callID = c.pending[0]
		c.pending = c.pending[1:]
		if callID == "" {
			return nil
		}
	case !c.seenPlanner:
		// A ReadPage continuation (After > 0) starts mid-turn with a fresh
		// transcriber; emit the result rather than dropping it silently.
		callID = id
	default:
		return nil
	}

	text := agyCleanResult(step.Content)
	failed := step.Status == "ERROR" || step.Error != ""
	if text == "" && step.Error != "" {
		text = step.Error
	}
	cut, truncated := chat.Truncate(text, chat.ToolResultMax)

	imagePaths := agyImagePaths(c.home, step.Media)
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
	return agyEncodeWithMedia(entry, blocks, imagePaths, max)
}

func (*antigravityChat) systemStep(id string, step agyStep, _ int) [][]byte {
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

// agyUserText extracts what the person typed from Antigravity's wrapped
// `USER_INPUT` content (`<USER_REQUEST>\n...\n</USER_REQUEST>` followed by
// `<ADDITIONAL_METADATA>` and optional `<USER_SETTINGS_CHANGE>`). Requires the
// opening tag at the start and uses the last closing tag so prompts mentioning
// `<USER_REQUEST>` or `</USER_REQUEST>` in text or code fences stay intact.
func agyUserText(content string) string {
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

// agyCleanResult strips the leading `Created At:` / `Completed At:` timestamp
// header lines Antigravity prepends to tool result content.
func agyCleanResult(content string) string {
	for {
		trimmed := strings.TrimLeft(content, "\r\n")
		if strings.HasPrefix(trimmed, "Created At:") || strings.HasPrefix(trimmed, "Completed At:") {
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

// agyTool maps Antigravity's tool names and argument shapes onto the tool names
// the console renders natively (`packages/frontend/consumer/src/modules/chat/chat-tools.ts`).
func agyTool(name string, args map[string]any) (string, map[string]any) {
	if args == nil {
		args = map[string]any{}
	}
	switch name {
	case "run_command":
		return "Bash", map[string]any{
			"command":     args["CommandLine"],
			"description": args["toolSummary"],
		}
	case "read_file":
		return "Read", map[string]any{"file_path": args["Path"]}
	case "view_file":
		return "Read", map[string]any{"file_path": args["AbsolutePath"]}
	case "write_file":
		return "Write", map[string]any{"file_path": args["Path"], "content": args["Content"]}
	case "write_to_file":
		return "Write", map[string]any{"file_path": args["TargetFile"], "content": args["CodeContent"]}
	case "edit_file":
		return "Edit", map[string]any{
			"file_path":  args["Path"],
			"old_string": args["Target"],
			"new_string": args["Replacement"],
		}
	case "replace_file_content":
		return "Edit", map[string]any{
			"file_path":  args["TargetFile"],
			"old_string": args["TargetContent"],
			"new_string": args["ReplacementContent"],
		}
	case "multi_replace_file_content":
		var edits []any
		if chunks, ok := args["ReplacementChunks"].([]any); ok {
			for _, raw := range chunks {
				if chunk, ok := raw.(map[string]any); ok {
					edits = append(edits, map[string]any{
						"old_string": chunk["TargetContent"],
						"new_string": chunk["ReplacementContent"],
					})
				}
			}
		}
		return "MultiEdit", map[string]any{"file_path": args["TargetFile"], "edits": edits}
	case "grep_search":
		return "Grep", map[string]any{"pattern": args["Query"], "path": args["SearchPath"]}
	case "find_by_name":
		return "Glob", map[string]any{"pattern": args["Pattern"], "path": args["SearchDirectory"]}
	case "list_dir":
		return "LS", map[string]any{"path": args["DirectoryPath"]}
	case "search_web":
		return "WebSearch", map[string]any{"query": args["query"]}
	case "read_url_content":
		return "WebFetch", map[string]any{"url": args["Url"]}
	case "update_steps":
		return "TodoWrite", map[string]any{"todos": agyTodos(args["steps"])}
	case "invoke_subagent":
		return "Task", map[string]any{
			"subagent_type": args["TypeName"],
			"description":   args["Role"],
			"prompt":        args["Prompt"],
		}
	}
	if name == "" {
		name = "tool"
	}
	return name, args
}

// agyTodos maps Antigravity's `update_steps` items (`{title, status}` with
// `done`) to the `TodoWrite` shape (`{content, status}` with `completed`).
func agyTodos(raw any) []any {
	items, ok := raw.([]any)
	if !ok {
		return nil
	}
	todos := make([]any, 0, len(items))
	for _, item := range items {
		row, ok := item.(map[string]any)
		if !ok {
			continue
		}
		title, _ := row["title"].(string)
		if strings.TrimSpace(title) == "" {
			continue
		}
		status := "pending"
		switch s, _ := row["status"].(string); s {
		case "in_progress":
			status = "in_progress"
		case "done", "completed":
			status = "completed"
		}
		todos = append(todos, map[string]any{"content": title, "status": status})
	}
	return todos
}

// agyImagePaths collects image media entries, resolving each path and keeping
// only those that live inside home (after symlink resolution); an image outside
// home keeps an empty slot so it still renders as a placeholder without reading
// outside Antigravity's data directory.
func agyImagePaths(home string, media []agyMedia) []string {
	var paths []string
	var resolvedHome string
	if home != "" {
		if r, err := filepath.EvalSymlinks(home); err == nil {
			resolvedHome = r
		}
	}
	for _, m := range media {
		if m.MimeType != "" && !strings.HasPrefix(m.MimeType, "image/") {
			continue
		}
		var safePath string
		if resolvedHome != "" && m.URI != "" {
			if p := agyURIPath(m.URI); p != "" {
				if resolved, err := filepath.EvalSymlinks(p); err == nil {
					if rel, err := filepath.Rel(resolvedHome, resolved); err == nil &&
						rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
						safePath = resolved
					}
				}
			}
		}
		paths = append(paths, safePath)
	}
	return paths
}

// agyEncodeWithMedia marshals entry and fills in scaled JPEG previews for any
// readable image paths that fit under max. An entry already over max before
// previews is still returned so ReadPage counts it in Dropped and Follow drops it.
func agyEncodeWithMedia(entry chat.Entry, blocks []chat.Block, imagePaths []string, max int) [][]byte {
	bare, err := json.Marshal(entry)
	if err != nil {
		return nil
	}
	if len(imagePaths) == 0 || max <= 0 || len(bare) > max {
		return [][]byte{bare}
	}
	share := (max - len(bare) - len(imagePaths)*chat.PreviewOverhead) / len(imagePaths)
	if share < chat.PreviewMinBytes {
		return [][]byte{bare}
	}
	var slots []**chat.ImageSource
	for i := range blocks {
		if blocks[i].Type == "image" || blocks[i].Type == "tool_result" {
			slots = append(slots, blocks[i].Slots()...)
		}
	}
	loaded := false
	for i, slot := range slots {
		if i >= len(imagePaths) || imagePaths[i] == "" {
			continue
		}
		if data, ok := readBoundedFile(imagePaths[i], antigravityImageMax); ok {
			if preview := chat.PreviewBytes(data, share); preview != nil {
				*slot = preview
				loaded = true
			}
		}
	}
	if !loaded {
		return [][]byte{bare}
	}
	encoded, err := json.Marshal(entry)
	if err != nil || len(encoded) > max {
		return [][]byte{bare}
	}
	return [][]byte{encoded}
}

func readBoundedFile(path string, limit int64) ([]byte, bool) {
	file, err := os.Open(path) //nolint:gosec // path is validated under Antigravity's own home directory
	if err != nil {
		return nil, false
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, false
	}
	return data, true
}
