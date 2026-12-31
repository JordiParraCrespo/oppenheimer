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

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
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
)

// usageMeter is one session's running totals, read off its agent's own
// files: its conversation and its subagents', each a source of its own.
type usageMeter struct {
	// mains is every conversation file the session's agent has been in,
	// read on each pass: after `/clear`, `/resume` or `/new` the one left
	// behind may still hold lines the meter has not read.
	mains  map[string]bool
	files  map[string]*meteredFile
	tokens map[chat.TokenKey]*domain.UsageTokens
	tools  map[chat.ToolKey]*toolTally
	// limits is the latest reading of each window.
	limits map[string]domain.UsageLimit
	// status is the version of the Claude Code status file last read.
	status statusVersion
	// own is the agent's own meter, for one that keeps no files of lines.
	own chat.SessionMeter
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
	lines   chat.LineMeter
	// whole is whether the file was read to its end at least once.
	whole bool
}

func newUsageMeter() *usageMeter {
	return &usageMeter{
		mains:  map[string]bool{},
		files:  map[string]*meteredFile{},
		tokens: map[chat.TokenKey]*domain.UsageTokens{},
		tools:  map[chat.ToolKey]*toolTally{},
		limits: map[string]domain.UsageLimit{},
	}
}

// Usage implements app.UsageReader: the session's running totals so far,
// read from where the last call stopped. An agent whose files do not say
// (chat.UsageSource, chat.SessionUsageSource) has none.
func (r *Reader) Usage(session domain.Session) domain.UsageTotals {
	if agent, ok := r.agents[session.Agent].(chat.SessionUsageSource); ok {
		meter := r.meterOf(session.ID)
		if meter.own == nil {
			meter.own = agent.NewSessionMeter()
		}
		meter.own.Measure(session, meter)
		return meter.totals()
	}
	source, ok := r.agents[session.Agent].(chat.Source)
	if !ok {
		return domain.UsageTotals{}
	}
	usage, ok := source.(chat.UsageSource)
	if !ok {
		return domain.UsageTotals{}
	}
	find, ok := source.Finder(session)
	if !ok {
		return domain.UsageTotals{}
	}
	meter := r.meterOf(session.ID)

	if main := find(); main != "" {
		meter.mains[main] = true
	}
	if held, ok := source.(chat.HeldSource); ok {
		if main := held.Held(session); main != "" {
			meter.mains[main] = true
		}
	}
	keyOf := usageSource
	if keyed, ok := source.(chat.UsageSourceKey); ok {
		keyOf = func(path string) string {
			if key := keyed.SourceKey(path); key != "" {
				return clampSource(key)
			}
			return usageSource(path)
		}
	}
	for main := range meter.mains {
		meter.read(main, keyOf(main), usage.NewMeter)
		if subs, ok := source.(chat.SubagentSource); ok {
			for _, sub := range subs.Subagents(main) {
				meter.read(sub.Path, keyOf(sub.Path), usage.NewMeter)
			}
		}
	}
	if status, ok := source.(chat.StatusSource); ok && r.statusDir != "" {
		meter.readStatus(r.statusDir, status.StatusConversation(session))
	}
	totals := meter.totals()
	if recount, ok := source.(chat.RecountSource); ok {
		totals.Counting = recount.Counting()
		totals = meter.wholeOnly(totals)
	}
	return totals
}

// meterOf is the session's meter, made when there is none.
func (r *Reader) meterOf(session string) *usageMeter {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.meters == nil {
		r.meters = map[string]*usageMeter{}
	}
	meter := r.meters[session]
	if meter == nil {
		meter = newUsageMeter()
		r.meters[session] = meter
	}
	return meter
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
func (m *usageMeter) read(path, source string, newLines func() chat.LineMeter) {
	file := m.files[path]
	if file == nil {
		file = &meteredFile{source: source, lines: newLines()}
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
		file.whole = true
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
	file.whole = file.whole || file.offset >= info.Size()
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
			file.lines.Line(line, m, file.source)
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
	return clampSource(strings.TrimSuffix(filepath.Base(path), filepath.Ext(path)))
}

func clampSource(name string) string {
	if len(name) > domain.UsageSourceMax {
		name = name[len(name)-domain.UsageSourceMax:]
	}
	return name
}

func (m *usageMeter) AddTokens(key chat.TokenKey, messages, input, output, cacheRead, cacheWrite int64) {
	if len(key.Model) > domain.UsageModelMax {
		key.Model = key.Model[:domain.UsageModelMax]
	}
	bucket := m.tokens[key]
	if bucket == nil {
		bucket = &domain.UsageTokens{Source: key.Source, Hour: key.Hour, Model: key.Model}
		m.tokens[key] = bucket
	}
	bucket.Messages += messages
	bucket.InputTokens += input
	bucket.OutputTokens += output
	bucket.CacheReadTokens += cacheRead
	bucket.CacheWriteTokens += cacheWrite
}

func (m *usageMeter) Call(key chat.ToolKey, knowsErrors bool) {
	tally := m.tally(key)
	tally.calls++
	tally.knowsErrors = tally.knowsErrors || knowsErrors
}

func (m *usageMeter) Uncalled(key chat.ToolKey) { m.tally(key) }

// tally is the bucket of key, made empty when there is none.
func (m *usageMeter) tally(key chat.ToolKey) *toolTally {
	if len(key.Tool) > domain.UsageToolMax {
		key.Tool = key.Tool[:domain.UsageToolMax]
	}
	tally := m.tools[key]
	if tally == nil {
		tally = &toolTally{}
		m.tools[key] = tally
	}
	return tally
}

func (m *usageMeter) Failed(key chat.ToolKey) {
	if len(key.Tool) > domain.UsageToolMax {
		key.Tool = key.Tool[:domain.UsageToolMax]
	}
	if tally := m.tools[key]; tally != nil && tally.errors < tally.calls {
		tally.errors++
	}
}

func (m *usageMeter) Sample(window string, used float64, resetsAt, observedAt int64) {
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
	if !chat.ConversationPattern.MatchString(conversation) {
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
		m.Sample(domain.UsageWindowFiveHour, w.UsedPercentage, w.ResetsAt, at)
	}
	if w := status.RateLimits.SevenDay; w != nil {
		m.Sample(domain.UsageWindowSevenDay, w.UsedPercentage, w.ResetsAt, at)
	}
}

// wholeOnly is totals without the files still being read for the first time:
// a newer counting replaces what is stored, so half a file's would lose the
// rest of a session that is not read again.
func (m *usageMeter) wholeOnly(totals domain.UsageTotals) domain.UsageTotals {
	partial := map[string]bool{}
	for _, file := range m.files {
		if !file.whole {
			partial[file.source] = true
		}
	}
	totals.Tokens = slices.DeleteFunc(totals.Tokens, func(b domain.UsageTokens) bool { return partial[b.Source] })
	totals.Tools = slices.DeleteFunc(totals.Tools, func(b domain.UsageTool) bool { return partial[b.Source] })
	return totals
}

// totals is every bucket so far, in a stable order.
func (m *usageMeter) totals() domain.UsageTotals {
	var out domain.UsageTotals
	for _, bucket := range m.tokens {
		out.Tokens = append(out.Tokens, *bucket)
	}
	for key, tally := range m.tools {
		tool := domain.UsageTool{Source: key.Source, Hour: key.Hour, Tool: key.Tool, Calls: tally.calls}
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
