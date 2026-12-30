package parts

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/retry"
)

// How often a store is asked: a check at most every checkEvery while it says
// something changed and every pollEvery while it says nothing, for its
// sessions and its last lastRead messages. The whole history is read once per
// attachment, and again only when the window no longer reaches what was
// already sent.
const (
	checkEvery = 300 * time.Millisecond
	pollEvery  = 2 * time.Second
	retryEvery = time.Second
	lastRead   = 20
)

// Options say which conversation to follow, and where it goes.
type Options struct {
	Store Store
	// Since is when the session launched, in Unix milliseconds, and Directory
	// where: its conversation is a root one there, touched since.
	Since     int64
	Directory string
	// Pick is the session's conversation among roots, or "", given the one the
	// chat shows; nil keeps that one while it is listed, else takes the newest.
	Pick func(ctx context.Context, roots []Session, shown string) string

	// Questions is the agent whose dialog the console answers a `question` in
	// (chat.QuestionTool); "" for one it does not, whose question stays a call.
	Questions string

	EntryMax, BatchMax int
	// Older is asks for the turns before an entry (app.ChatAsks); nil sends
	// the whole history.
	Older <-chan int64
	Emit  func(app.ChatBatch) error
}

// Follow follows the session's conversation until ctx ends. A store that does
// not answer (an agent starting, or restarting) is asked again every
// retryEvery, and each time it answers again the history starts over.
func Follow(ctx context.Context, opts Options) {
	opts.Directory = Directory(opts.Directory)
	for {
		_ = newFollower(opts).run(ctx)
		if retry.Wait(ctx, retryEvery) != nil {
			return
		}
	}
}

// How far a part has been sent: a part sent whole, or a tool call whose call
// went and whose result has not.
const (
	sentCall = 1
	sentAll  = 2
)

// follower is one connection's read of the conversation.
type follower struct {
	api       Store
	since     int64
	directory string
	pick      func(ctx context.Context, roots []Session, shown string) string
	entryMax  int
	// questions is Options.Questions.
	questions string
	older     <-chan int64
	out       *chat.Outbox

	session string
	// sent is how far each message and part has been sent.
	sent map[string]int
	// newest is the newest message id read, and full asks the next check for
	// the whole history rather than its last lastRead messages.
	newest string
	// idle is what readEnd waits on.
	idle idleSeen
	full bool
	// windowed is off once a window read did not reach the newest message
	// already read: a store that pages from the oldest, read whole.
	windowed bool

	// agent is the subagent this follower reads for its parent, whose
	// entries it marks as the subagent's (chat.SubagentEntryType); "" for the
	// session's own conversation.
	agent string
	// children are the subagents the conversation's `task` calls started,
	// by their conversation, and order the order they were met in.
	children map[string]*subagent
	order    []string
}

// subagent is one subagent a `task` call started: what its entry says,
// what was last sent of it, and its conversation's own read.
type subagent struct {
	meta chat.SubagentMeta
	sent []byte
	read *follower
	// done is a subagent that has ended and been read since, or whose
	// conversation the store would not serve childTries times.
	done bool
	// failed is how many reads of its conversation have failed in a row.
	failed int
}

// childTries is how many times a subagent's conversation is asked
// for and refused before it is left: a deleted conversation never
// comes back.
const childTries = 5

func newFollower(opts Options) *follower {
	return &follower{
		api: opts.Store, since: opts.Since, directory: opts.Directory, pick: opts.Pick, entryMax: opts.EntryMax,
		questions: opts.Questions, older: opts.Older,
		out:  &chat.Outbox{EntryMax: opts.EntryMax, BatchMax: opts.BatchMax, Emit: opts.Emit, Reset: true, History: chat.HistoryComing},
		sent: map[string]int{}, windowed: true, children: map[string]*subagent{},
	}
}

// run checks the conversation when the event stream says it changed, and on
// a slower clock without it, until ctx ends or the store stops answering.
func (f *follower) run(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	changed := make(chan struct{}, 1)
	crash.Go("hearing of a conversation's changes", func() {
		_ = f.api.Events(ctx, func(string) {
			select {
			case changed <- struct{}{}:
			default:
			}
		})
	})
	poll := time.NewTicker(pollEvery)
	defer poll.Stop()
	for {
		if err := f.check(ctx); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return nil
		case <-poll.C:
		case before := <-f.older:
			f.out.AskEarlier(before)
		case <-changed:
			// Several events in a burst are one read.
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(checkEvery):
			}
		}
	}
}

// check reads what changed and sends it. An error is the store not answering.
func (f *follower) check(ctx context.Context) error {
	f.out.FlushOlder()
	if len(f.out.Pending) > 0 && !f.out.Flush() {
		return nil
	}
	session, err := f.conversation(ctx)
	if err != nil {
		return err
	}
	starts := session != f.session
	if starts {
		// Another conversation (the first, or `/new`): its history from the top.
		f.session, f.sent, f.newest, f.full = session, map[string]int{}, "", true
		f.out.Restart()
		f.children, f.order = map[string]*subagent{}, nil
	}
	if session == "" {
		// Nothing said yet: say so once, so the view can wait for it.
		f.out.HistoryIn()
		f.out.Flush()
		return nil
	}
	messages, err := f.messages(ctx)
	if err != nil {
		return err
	}
	for i, message := range messages {
		f.read(message)
		if i < len(messages)-1 && message.cut() {
			f.interrupted(message.Info)
		}
	}
	if err := f.readChildren(ctx); err != nil {
		return err
	}
	if n := len(messages); n > 0 {
		f.readEnd(ctx, messages[n-1])
	}
	if starts && f.older != nil {
		f.out.KeepEarlier()
	}
	f.out.HistoryIn()
	f.out.Flush()
	return nil
}

// readChildren reads each subagent's conversation while it runs, and once
// more after it has ended, sending its entry whenever what it says changed.
// The newest chat.SubagentsMax are followed.
func (f *follower) readChildren(ctx context.Context) error {
	order := f.order
	if len(order) > chat.SubagentsMax {
		order = order[len(order)-chat.SubagentsMax:]
	}
	for _, id := range order {
		child := f.children[id]
		meta := child.meta
		meta.Type = chat.SubagentEntryType
		if encoded, err := json.Marshal(meta); err == nil && !bytes.Equal(encoded, child.sent) && len(encoded) <= f.entryMax {
			f.out.Pending = append(f.out.Pending, string(encoded))
			child.sent = encoded
		}
		if child.done {
			continue
		}
		if child.read == nil {
			child.read = &follower{
				questions: f.questions,
				api:       f.api, entryMax: f.entryMax, out: f.out, session: id, agent: id,
				sent: map[string]int{}, full: true, windowed: true,
			}
		}
		messages, err := child.read.messages(ctx)
		if err != nil {
			if ctx.Err() != nil {
				return err
			}
			// One subagent the store will not serve never holds up the
			// session's own conversation.
			child.failed++
			child.done = child.failed >= childTries
			continue
		}
		child.failed = 0
		for _, message := range messages {
			child.read.read(message)
		}
		child.done = meta.State != chat.SubagentRunning
	}
	return nil
}

// noteChild takes in what a `task` call says of the subagent it started.
func (f *follower) noteChild(part Part, input any) {
	state := part.State
	if part.Tool != "task" || state.Metadata == nil || !idPattern.MatchString(state.Metadata.SessionID) {
		return
	}
	id := state.Metadata.SessionID
	child, ok := f.children[id]
	if !ok {
		child = &subagent{}
		f.children[id] = child
		f.order = append(f.order, id)
	}
	fields, _ := input.(map[string]any)
	stringOf := func(key string) string {
		value, _ := fields[key].(string)
		return value
	}
	child.meta = chat.SubagentMeta{
		ID: id, ParentToolUseID: part.CallID,
		AgentType: stringOf("subagent_type"), Description: stringOf("description"),
		State: chat.SubagentRunning,
	}
	if model := state.Metadata.Model; model != nil {
		child.meta.Model = model.ModelID
	}
	switch state.Status {
	case "completed":
		child.meta.State = chat.SubagentCompleted
	case "error":
		child.meta.State = chat.SubagentFailed
	}
	if child.meta.State == chat.SubagentRunning {
		// Running again (a `task_id` resumed it): read it again.
		child.done = false
	}
}

// conversation is the session's conversation, or "" while there is none.
func (f *follower) conversation(ctx context.Context) (string, error) {
	roots, err := Roots(ctx, f.api, f.since, f.directory)
	if err != nil {
		return "", err
	}
	if f.pick != nil {
		return f.pick(ctx, roots, f.session), nil
	}
	if slices.ContainsFunc(roots, func(s Session) bool { return s.ID != "" && s.ID == f.session }) {
		return f.session, nil
	}
	return Newest(roots, func(Session) bool { return true }), nil
}

// messages is the conversation's messages, oldest first: its last few once
// the history is in, the whole of it when the last few do not reach back to
// what was already read.
func (f *follower) messages(ctx context.Context) ([]Message, error) {
	if !f.full && f.windowed {
		window, err := f.api.Messages(ctx, f.session, lastRead)
		if err != nil {
			return nil, err
		}
		switch {
		case len(window) == 0:
		case window[len(window)-1].Info.ID < f.newest:
			f.windowed = false
		case len(window) < lastRead || f.sent[window[0].Info.ID] > 0:
			f.note(window)
			return window, nil
		}
	}
	all, err := f.api.Messages(ctx, f.session, 0)
	if err != nil {
		return nil, err
	}
	f.full = false
	f.note(all)
	return all, nil
}

func (f *follower) note(messages []Message) {
	if n := len(messages); n > 0 && messages[n-1].Info.ID > f.newest {
		f.newest = messages[n-1].Info.ID
	}
}

// read queues what in one message is finished and not yet sent.
func (f *follower) read(message Message) {
	switch message.Info.Role {
	case "user":
		f.readUser(message)
	case "assistant":
		f.readAssistant(message)
	}
}

func (f *follower) readUser(message Message) {
	info := message.Info
	if f.sent[info.ID] == sentAll || len(message.Parts) == 0 {
		return
	}
	f.sent[info.ID] = sentAll
	at := stamp(info.Time.Created)
	var blocks []chat.Block
	for _, part := range message.Parts {
		switch part.Type {
		case "text":
			if part.Synthetic || part.Ignored || part.Text == "" {
				continue
			}
			text, cut := chat.Truncate(part.Text, chat.TextMax)
			blocks = append(blocks, chat.Block{Type: "text", Text: text, Truncated: cut})
		case "file":
			if len(part.Mime) > 6 && part.Mime[:6] == "image/" {
				blocks = append(blocks, chat.ImageBlock(chat.DataURLImage(part.URL)))
			} else {
				blocks = append(blocks, chat.Block{Type: "document"})
			}
		case "compaction":
			f.add(chat.Entry{
				Type: "user", UUID: part.ID, Timestamp: at, IsCompactSummary: true,
				Message: chat.Message{Role: "user", Content: "compacted"},
			})
		}
	}
	if len(blocks) > 0 {
		f.add(chat.Entry{Type: "user", UUID: info.ID, Timestamp: at, Message: chat.Message{Role: "user", Content: blocks}})
	}
}

func (f *follower) readAssistant(message Message) {
	info := message.Info
	settled := info.Time.Completed != 0 || info.Error != nil
	var usage *chat.Usage
	if t := info.Tokens; t != nil && t.Input+t.Cache.Read+t.Cache.Write > 0 {
		usage = &chat.Usage{
			InputTokens: t.Input, CacheReadInputTokens: t.Cache.Read,
			CacheCreationInputTokens: t.Cache.Write, OutputTokens: t.Output,
		}
	}
	say := func(id string, at int64, block chat.Block) {
		if at == 0 {
			at = info.Time.Created
		}
		f.add(chat.Entry{
			Type: "assistant", UUID: id, Timestamp: stamp(at),
			Message: chat.Message{ID: info.ID, Role: "assistant", Model: info.ModelID, Content: []chat.Block{block}, Usage: usage},
		})
	}
	for _, part := range message.Parts {
		if f.sent[part.ID] == sentAll {
			continue
		}
		start, ended := int64(0), settled
		if part.Time != nil {
			start, ended = part.Time.Start, ended || part.Time.End != 0
		}
		switch part.Type {
		case "text", "reasoning":
			if info.Mode == Compaction || !ended || part.Synthetic || part.Ignored {
				continue
			}
			f.sent[part.ID] = sentAll
			if part.Text == "" {
				continue
			}
			if part.Type == "text" {
				text, cut := chat.Truncate(part.Text, chat.TextMax)
				say(part.ID, start, chat.Block{Type: "text", Text: text, Truncated: cut})
			} else {
				text, cut := chat.Truncate(part.Text, chat.ThinkingMax)
				say(part.ID, start, chat.Block{Type: "thinking", Thinking: text, Truncated: cut})
			}
		case "tool":
			f.readTool(part, say)
		}
	}
	if info.Error != nil && f.sent["error:"+info.ID] == 0 {
		f.sent["error:"+info.ID] = sentAll
		at := stamp(info.Time.Completed)
		if info.Error.Name == Aborted {
			f.add(chat.Entry{Type: "user", UUID: "error:" + info.ID, Timestamp: at, Message: chat.Message{Role: "user", Content: chat.Interrupted}})
		} else {
			reason := info.Error.Data.Message
			if reason == "" {
				reason = info.Error.Name
			}
			text, _ := chat.Truncate("**"+info.Error.Name+"**: "+reason, chat.TextMax)
			say("error:"+info.ID, info.Time.Completed, chat.Block{Type: "text", Text: text})
		}
	}
}

// readTool sends a call once it runs, as `tool_use`, and its result once it
// has ended, as `tool_result` on a user line, which is where the chat pairs
// them.
func (f *follower) readTool(part Part, say func(id string, at int64, block chat.Block)) {
	state := part.State
	if state == nil || state.Status == "pending" || part.CallID == "" {
		return
	}
	var start, end int64
	if state.Time != nil {
		start, end = state.Time.Start, state.Time.End
	}
	var input any
	_ = json.Unmarshal(state.Input, &input)
	if f.agent == "" {
		f.noteChild(part, input)
	}
	uses := toolUses(part.Tool, input)
	if f.asks(part) {
		uses = []use{{chat.QuestionTool, chat.QuestionInput(f.questions, questionsOf(state.Input))}}
	}
	if f.sent[part.ID] < sentCall {
		for n, one := range uses {
			input, cut := chat.CompactValue(one.input, chat.ToolInputMax)
			say(useID(part.ID, n), start, chat.Block{Type: "tool_use", ID: useID(part.CallID, n), Name: one.name, Input: input, Truncated: cut})
		}
		f.sent[part.ID] = sentCall
	}
	if !hasEnded(part) {
		return
	}
	f.sent[part.ID] = sentAll
	output := state.Output
	if state.Status == "error" {
		output = state.Error
	} else if f.asks(part) {
		if said, ok := answersOf(state.Input, state.Metadata); ok {
			output = said
		}
	}
	text, cut := chat.Truncate(output, chat.ToolResultMax)
	for n := range uses {
		f.add(chat.Entry{
			Type: "user", UUID: useID(part.ID, n) + ":result", Timestamp: stamp(end),
			Message: chat.Message{Role: "user", Content: []chat.Block{{
				Type: "tool_result", ToolUseID: useID(part.CallID, n), IsError: failed(part), Content: text, Truncated: cut,
			}}},
		})
	}
}

// hasEnded reports whether a call has its result.
func hasEnded(part Part) bool {
	return part.State.Status == "completed" || part.State.Status == "error"
}

// failed reports whether a call that ended did so badly.
func failed(part Part) bool {
	return part.State.Status == "error" || exitedBadly(part)
}

// exitedBadly reports whether part is a command the store calls completed
// though it failed: it says so (`providerIsError`), or it ended on a code other
// than 0, or on none, being stopped or out of time.
func exitedBadly(part Part) bool {
	if part.State.Metadata == nil {
		return false
	}
	if part.State.Metadata.ProviderIsError {
		return true
	}
	if part.Tool != "bash" {
		return false
	}
	if string(part.State.Metadata.Exit) == "null" {
		return true
	}
	var code int
	return json.Unmarshal(part.State.Metadata.Exit, &code) == nil && code != 0
}

// add queues one entry, leaving out one that does not fit in a frame.
func (f *follower) add(entry chat.Entry) {
	if f.agent != "" {
		entry.IsSidechain, entry.AgentID = true, f.agent
	}
	encoded, err := json.Marshal(entry)
	if err != nil || len(encoded) > f.entryMax {
		return
	}
	if blocks, ok := entry.Message.Content.([]chat.Block); ok {
		encoded = chat.WithPreviews(entry, blocks, encoded, f.entryMax)
	}
	f.out.Pending = append(f.out.Pending, string(encoded))
}
