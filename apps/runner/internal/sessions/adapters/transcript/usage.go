package transcript

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

var _ app.UsageReader = (*Reader)(nil)

const (
	// usageReadMax bounds one pass's read of one file, so a long history is
	// measured over a few passes instead of holding the loop.
	usageReadMax = 16 << 20
	// usageLineMax is the longest line the meter reads; a longer one (a
	// pasted file, a huge tool result) is skipped whole.
	usageLineMax = 8 << 20
	// syntheticModel is what Claude Code names a message it wrote itself
	// (an interruption, an API error), which no model answered.
	syntheticModel = "<synthetic>"
)

// usageMeter is one session's running totals, read off its agent's own
// files: its conversation and its subagents', each a source of its own.
type usageMeter struct {
	// mains is every conversation file the session's agent has been in,
	// read on each pass: after `/clear`, `/resume` or `/new` the one left
	// behind may still hold lines the meter has not read.
	mains  map[string]bool
	files  map[string]*meteredFile
	tokens map[tokenKey]*domain.UsageTokens
	tools  map[toolKey]*toolTally
	// limits is the latest reading of each window.
	limits map[string]domain.UsageLimit
	// status is the version of the Claude Code status file last read.
	status statusVersion
}

type tokenKey struct {
	source string
	hour   int64
	model  string
}

type toolKey struct {
	source string
	hour   int64
	tool   string
}

type toolTally struct {
	calls  int64
	errors int64
	// knowsErrors is whether the agent says which calls failed.
	knowsErrors bool
}

// meteredFile is how far one file has been read, and what its lines left
// open: the messages already counted, the calls still waiting on a result.
type meteredFile struct {
	source  string
	offset  int64
	partial []byte
	lines   lineMeter
}

// heldSource is an agent whose finder follows the conversation the agent
// reports before the session holds it: its held file is the one the session
// still names, read too so a conversation left before any pass read it is
// measured.
type heldSource interface {
	held(session domain.Session) string
}

// lineMeter reads one agent's lines into a meter.
type lineMeter interface {
	line(line []byte, into *usageMeter, source string)
}

func newUsageMeter() *usageMeter {
	return &usageMeter{
		mains:  map[string]bool{},
		files:  map[string]*meteredFile{},
		tokens: map[tokenKey]*domain.UsageTokens{},
		tools:  map[toolKey]*toolTally{},
		limits: map[string]domain.UsageLimit{},
	}
}

// Usage implements app.UsageReader: the session's running totals so far,
// read from where the last call stopped. Claude Code's and Codex's files
// are measured; any other agent has none.
func (r *Reader) Usage(session domain.Session) domain.UsageTotals {
	source, ok := r.chats[session.Agent]
	if !ok || (session.Agent != domain.AgentClaude && session.Agent != domain.AgentCodex) {
		return domain.UsageTotals{}
	}
	find, ok := source.finder(session)
	if !ok {
		return domain.UsageTotals{}
	}
	r.mu.Lock()
	if r.meters == nil {
		r.meters = map[string]*usageMeter{}
	}
	meter := r.meters[session.ID]
	if meter == nil {
		meter = newUsageMeter()
		r.meters[session.ID] = meter
	}
	r.mu.Unlock()

	newLines := func() lineMeter { return &codexMeter{calls: map[string]toolKey{}} }
	if session.Agent == domain.AgentClaude {
		newLines = func() lineMeter {
			return &claudeMeter{messages: map[string]*claudeCounted{}, calls: map[string]toolKey{}}
		}
	}
	if main := find(); main != "" {
		meter.mains[main] = true
	}
	if held, ok := source.(heldSource); ok {
		if main := held.held(session); main != "" {
			meter.mains[main] = true
		}
	}
	for main := range meter.mains {
		meter.read(main, newLines)
		if subs, ok := source.(subagentSource); ok {
			for _, sub := range subs.subagents(main) {
				meter.read(sub.path, newLines)
			}
		}
	}
	if claude, ok := source.(claudeReader); ok && r.statusDir != "" {
		meter.readStatus(r.statusDir, claude.conversation(session))
	}
	return meter.totals()
}

// PruneUsage implements app.UsageReader: it forgets the meters of the
// sessions keep does not name, so a closed session's state goes with it.
func (r *Reader) PruneUsage(keep map[string]bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for id := range r.meters {
		if !keep[id] {
			delete(r.meters, id)
		}
	}
}

// read measures what was appended to the file at path since the last read.
// A file that shrank was replaced: it is read again from its start, which
// counts nothing twice because its messages are kept by id.
func (m *usageMeter) read(path string, newLines func() lineMeter) {
	file := m.files[path]
	if file == nil {
		file = &meteredFile{source: usageSource(path), lines: newLines()}
		m.files[path] = file
	}
	info, err := os.Stat(path)
	if err != nil {
		return
	}
	if info.Size() < file.offset {
		file.offset, file.partial = 0, nil
	}
	if info.Size() == file.offset {
		return
	}
	f, err := os.Open(path) //nolint:gosec // the agent's own transcript, found by its finder
	if err != nil {
		return
	}
	defer func() { _ = f.Close() }()
	if _, err := f.Seek(file.offset, io.SeekStart); err != nil {
		return
	}
	chunk, err := io.ReadAll(io.LimitReader(f, usageReadMax))
	if err != nil {
		return
	}
	file.offset += int64(len(chunk))
	data := slices.Concat(file.partial, chunk)
	last := bytes.LastIndexByte(data, '\n')
	if last < 0 {
		file.partial = keepPartial(data)
		return
	}
	file.partial = keepPartial(data[last+1:])
	for rest := data[:last+1]; len(rest) > 0; {
		end := bytes.IndexByte(rest, '\n')
		line := rest[:end]
		rest = rest[end+1:]
		if len(line) > usageLineMax {
			continue
		}
		if line = bytes.TrimSpace(line); len(line) > 0 {
			file.lines.line(line, m, file.source)
		}
	}
}

// keepPartial keeps the start of a line still being written, unless it is
// already longer than any line the meter reads.
func keepPartial(data []byte) []byte {
	if len(data) > usageLineMax {
		return nil
	}
	return append([]byte(nil), data...)
}

// usageSource is a file's name as the report keys its buckets by: the
// conversation's id for a conversation, the subagent's file name for one.
func usageSource(path string) string {
	name := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
	if len(name) > domain.UsageSourceMax {
		name = name[len(name)-domain.UsageSourceMax:]
	}
	return name
}

// hourOf is the start of the hour a line's timestamp falls in, or of the
// current hour when the line has none it can read.
func hourOf(at string) int64 {
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		t = time.Now()
	}
	return t.Unix() / 3600 * 3600
}

func (m *usageMeter) addTokens(key tokenKey, messages, input, output, cacheRead, cacheWrite int64) {
	if len(key.model) > domain.UsageModelMax {
		key.model = key.model[:domain.UsageModelMax]
	}
	bucket := m.tokens[key]
	if bucket == nil {
		bucket = &domain.UsageTokens{Source: key.source, Hour: key.hour, Model: key.model}
		m.tokens[key] = bucket
	}
	bucket.Messages += messages
	bucket.InputTokens += input
	bucket.OutputTokens += output
	bucket.CacheReadTokens += cacheRead
	bucket.CacheWriteTokens += cacheWrite
}

func (m *usageMeter) call(key toolKey, knowsErrors bool) {
	if len(key.tool) > domain.UsageToolMax {
		key.tool = key.tool[:domain.UsageToolMax]
	}
	tally := m.tools[key]
	if tally == nil {
		tally = &toolTally{}
		m.tools[key] = tally
	}
	tally.calls++
	tally.knowsErrors = tally.knowsErrors || knowsErrors
}

func (m *usageMeter) failed(key toolKey) {
	if len(key.tool) > domain.UsageToolMax {
		key.tool = key.tool[:domain.UsageToolMax]
	}
	if tally := m.tools[key]; tally != nil && tally.errors < tally.calls {
		tally.errors++
	}
}

func (m *usageMeter) sample(window string, used float64, resetsAt, observedAt int64) {
	if window == "" || used < 0 || used > 100 || observedAt <= 0 {
		return
	}
	if seen, ok := m.limits[window]; ok && seen.ObservedAt >= observedAt {
		return
	}
	m.limits[window] = domain.UsageLimit{Window: window, UsedPercent: used, ResetsAt: max(resetsAt, 0), ObservedAt: observedAt}
}

// readStatus takes the plan's windows from the status line's file for the
// conversation, when it changed: Claude Code's own reading of its limits.
func (m *usageMeter) readStatus(dir, conversation string) {
	if !conversationPattern.MatchString(conversation) {
		return
	}
	path := statusPath(dir, conversation)
	info, err := os.Stat(path)
	if err != nil || info.Size() > statusEntryMax {
		return
	}
	seen := statusVersion{mod: info.ModTime(), size: info.Size()}
	if seen == m.status {
		return
	}
	data, err := os.ReadFile(path) //nolint:gosec // the runner's own state, named by a checked conversation id
	if err != nil {
		return
	}
	var status Status
	if json.Unmarshal(data, &status) != nil {
		return
	}
	m.status = seen
	if status.RateLimits == nil {
		return
	}
	at := info.ModTime().Unix()
	if w := status.RateLimits.FiveHour; w != nil {
		m.sample(domain.UsageWindowFiveHour, w.UsedPercentage, w.ResetsAt, at)
	}
	if w := status.RateLimits.SevenDay; w != nil {
		m.sample(domain.UsageWindowSevenDay, w.UsedPercentage, w.ResetsAt, at)
	}
}

// totals is every bucket so far, in a stable order.
func (m *usageMeter) totals() domain.UsageTotals {
	var out domain.UsageTotals
	for _, bucket := range m.tokens {
		if bucket.Messages > 0 {
			out.Tokens = append(out.Tokens, *bucket)
		}
	}
	for key, tally := range m.tools {
		tool := domain.UsageTool{Source: key.source, Hour: key.hour, Tool: key.tool, Calls: tally.calls}
		if tally.knowsErrors {
			errors := tally.errors
			tool.Errors = &errors
		}
		out.Tools = append(out.Tools, tool)
	}
	for _, limit := range m.limits {
		out.Limits = append(out.Limits, limit)
	}
	sort.Slice(out.Tokens, func(i, j int) bool {
		a, b := out.Tokens[i], out.Tokens[j]
		return a.Hour < b.Hour || a.Hour == b.Hour && (a.Source < b.Source || a.Source == b.Source && a.Model < b.Model)
	})
	sort.Slice(out.Tools, func(i, j int) bool {
		a, b := out.Tools[i], out.Tools[j]
		return a.Hour < b.Hour || a.Hour == b.Hour && (a.Source < b.Source || a.Source == b.Source && a.Tool < b.Tool)
	})
	sort.Slice(out.Limits, func(i, j int) bool { return out.Limits[i].Window < out.Limits[j].Window })
	return out
}

// claudeMeter reads Claude Code's lines. A message is written as one line
// per content block, each repeating its usage as it stood then, so a
// message is counted once, by its id, at the largest figures any of its
// lines gave.
type claudeMeter struct {
	messages map[string]*claudeCounted
	// calls is each tool call's bucket, by its id, for the result that
	// says whether it failed.
	calls map[string]toolKey
}

type claudeCounted struct {
	key   tokenKey
	usage chatUsage
}

type claudeMeterLine struct {
	Type      string `json:"type"`
	Timestamp string `json:"timestamp"`
	Message   *struct {
		ID      string          `json:"id"`
		Model   string          `json:"model"`
		Content json.RawMessage `json:"content"`
		Usage   *chatUsage      `json:"usage"`
	} `json:"message"`
}

func (c *claudeMeter) line(line []byte, into *usageMeter, source string) {
	// Most lines are messages; a summary or a snapshot is not worth decoding.
	if !bytes.Contains(line, []byte(`"message"`)) {
		return
	}
	var l claudeMeterLine
	if json.Unmarshal(line, &l) != nil || l.Message == nil {
		return
	}
	hour := hourOf(l.Timestamp)
	switch l.Type {
	case "assistant":
		c.assistant(l, hour, into, source)
	case "user":
		c.results(l.Message.Content, into)
	}
}

func (c *claudeMeter) assistant(l claudeMeterLine, hour int64, into *usageMeter, source string) {
	msg := l.Message
	if msg.Usage != nil && msg.Model != "" && msg.Model != syntheticModel {
		id := msg.ID
		if id == "" {
			id = l.Timestamp
		}
		seen := c.messages[id]
		if seen == nil {
			seen = &claudeCounted{key: tokenKey{source: source, hour: hour, model: msg.Model}}
			c.messages[id] = seen
			into.addTokens(seen.key, 1, 0, 0, 0, 0)
		}
		next := chatUsage{
			InputTokens:              max(seen.usage.InputTokens, msg.Usage.InputTokens),
			OutputTokens:             max(seen.usage.OutputTokens, msg.Usage.OutputTokens),
			CacheReadInputTokens:     max(seen.usage.CacheReadInputTokens, msg.Usage.CacheReadInputTokens),
			CacheCreationInputTokens: max(seen.usage.CacheCreationInputTokens, msg.Usage.CacheCreationInputTokens),
		}
		into.addTokens(seen.key, 0,
			next.InputTokens-seen.usage.InputTokens,
			next.OutputTokens-seen.usage.OutputTokens,
			next.CacheReadInputTokens-seen.usage.CacheReadInputTokens,
			next.CacheCreationInputTokens-seen.usage.CacheCreationInputTokens)
		seen.usage = next
	}
	var blocks []claudeBlock
	if json.Unmarshal(msg.Content, &blocks) != nil {
		return
	}
	for _, block := range blocks {
		if block.Type != "tool_use" || block.Name == "" || block.ID == "" {
			continue
		}
		if _, counted := c.calls[block.ID]; counted {
			continue
		}
		key := toolKey{source: source, hour: hour, tool: block.Name}
		c.calls[block.ID] = key
		into.call(key, true)
	}
}

// results marks the calls whose result says they failed.
func (c *claudeMeter) results(content json.RawMessage, into *usageMeter) {
	if len(content) == 0 || content[0] != '[' {
		return
	}
	var blocks []claudeBlock
	if json.Unmarshal(content, &blocks) != nil {
		return
	}
	for _, block := range blocks {
		if block.Type != "tool_result" {
			continue
		}
		key, ok := c.calls[block.ToolUseID]
		if !ok {
			continue
		}
		// A call has one result; a second line naming it counts nothing.
		delete(c.calls, block.ToolUseID)
		if block.IsError {
			into.failed(key)
		}
	}
}

// codexMeter reads a Codex rollout. Codex reports the conversation's tokens
// so far on each `token_count`, so a message's tokens are what that total
// grew by; the model is the turn's (`turn_context`).
type codexMeter struct {
	model string
	total codexTotals
	calls map[string]toolKey
}

type codexTotals struct {
	InputTokens       int64 `json:"input_tokens"`
	CachedInputTokens int64 `json:"cached_input_tokens"`
	OutputTokens      int64 `json:"output_tokens"`
}

type codexMeterPayload struct {
	Type   string          `json:"type"`
	Model  string          `json:"model"`
	Name   string          `json:"name"`
	CallID string          `json:"call_id"`
	ID     string          `json:"id"`
	Output json.RawMessage `json:"output"`
	Info   *struct {
		TotalTokenUsage *codexTotals `json:"total_token_usage"`
	} `json:"info"`
	RateLimits *struct {
		Primary   *codexWindow `json:"primary"`
		Secondary *codexWindow `json:"secondary"`
	} `json:"rate_limits"`
}

func (c *codexMeter) line(line []byte, into *usageMeter, source string) {
	var l codexLine
	if json.Unmarshal(line, &l) != nil {
		return
	}
	var p codexMeterPayload
	if json.Unmarshal(l.Payload, &p) != nil {
		return
	}
	hour := hourOf(l.Timestamp)
	switch {
	case l.Type == "turn_context" && p.Model != "":
		c.model = p.Model
	case l.Type == "event_msg" && p.Type == "token_count":
		c.tokens(p, hour, into, source)
		c.limits(p, l.Timestamp, into)
	case l.Type == "response_item":
		c.item(p, hour, into, source)
	}
}

func (c *codexMeter) tokens(p codexMeterPayload, hour int64, into *usageMeter, source string) {
	if p.Info == nil || p.Info.TotalTokenUsage == nil {
		return
	}
	now := *p.Info.TotalTokenUsage
	if now.InputTokens < c.total.InputTokens || now.OutputTokens < c.total.OutputTokens || now.CachedInputTokens < c.total.CachedInputTokens {
		// The total started over (a new conversation in the same file):
		// what it says now is all new.
		c.total = codexTotals{}
	}
	// Codex's input counts the cached part too; the report keeps them apart.
	uncached := max(now.InputTokens-now.CachedInputTokens, 0) - max(c.total.InputTokens-c.total.CachedInputTokens, 0)
	cached := now.CachedInputTokens - c.total.CachedInputTokens
	output := now.OutputTokens - c.total.OutputTokens
	c.total = now
	if uncached <= 0 && output == 0 && cached == 0 {
		return
	}
	model := c.model
	if model == "" {
		model = "unknown"
	}
	into.addTokens(tokenKey{source: source, hour: hour, model: model}, 1, max(uncached, 0), output, cached, 0)
}

func (c *codexMeter) limits(p codexMeterPayload, at string, into *usageMeter) {
	if p.RateLimits == nil {
		return
	}
	t, err := time.Parse(time.RFC3339Nano, at)
	if err != nil {
		return
	}
	for n, window := range []*codexWindow{p.RateLimits.Primary, p.RateLimits.Secondary} {
		if window == nil {
			continue
		}
		name := domain.UsageWindowFiveHour
		if window.WindowMinutes > 24*60 || (window.WindowMinutes == 0 && n == 1) {
			name = domain.UsageWindowSevenDay
		}
		into.sample(name, window.UsedPercent, window.ResetsAt, t.Unix())
	}
}

func (c *codexMeter) item(p codexMeterPayload, hour int64, into *usageMeter, source string) {
	switch p.Type {
	case "function_call", "custom_tool_call":
		c.called(p.CallID, p.Name, hour, into, source)
	case "local_shell_call":
		c.called(p.CallID, "local_shell", hour, into, source)
	case "web_search_call":
		c.called(p.ID, "web_search", hour, into, source)
	case "function_call_output", "custom_tool_call_output":
		key, ok := c.calls[p.CallID]
		if !ok {
			return
		}
		delete(c.calls, p.CallID)
		if _, failed := codexOutput(p.Output); failed {
			into.failed(key)
		}
	}
}

func (c *codexMeter) called(id, name string, hour int64, into *usageMeter, source string) {
	if name == "" {
		return
	}
	key := toolKey{source: source, hour: hour, tool: name}
	if id != "" {
		if _, counted := c.calls[id]; counted {
			return
		}
		c.calls[id] = key
	}
	into.call(key, true)
}
