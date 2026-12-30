package hermes

import (
	"context"
	"database/sql"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Hermes keeps every conversation in one SQLite database, `state.db` in its
// home: a `sessions` row per conversation, which a CLI conversation stamps
// with the directory it was started in (`cwd`) and when (`started_at`, Unix
// seconds), and a `messages` row per message in OpenAI's chat shape (a
// role, its text, the assistant's `tool_calls` and a tool's reply by
// `tool_call_id`, and the model's `reasoning`). Read off hermes-agent's own
// schema (`persistence/sqlite/_schema_ddl.py`), opened read only.
//
// A session's conversation is the newest CLI conversation Hermes started in
// the session's directory since the session was created: a worktree is the
// session's own and never reused, so it is this session's and no other's.
// Hermes names it itself, and `--continue` reopens it, so it is found the same
// way after a restart. When Hermes compacts a long conversation it ends that
// row with `compression` and carries on in a child row, so the chat reads the
// chain back to its first row, and leaves out what a child copied of its
// parent's last turn.
//
// What the chat shows is what Hermes shows: the rows that are live or were
// archived by a compaction (`active = 1 OR compacted = 1`), never a turn the
// person undid, and never a row only the model reads (`model_only` in its
// `display_metadata`, as a micro-compaction's merge of the turns it keeps
// showing). A compaction copies the turns it keeps into new rows, so each
// message is shown once, at its first row: copies share role, content and
// time, and a tool's reply or the summary also its `message_uid`
// (`_dedupe_display_generations` in Hermes). An undo, a rewrite in place
// (Hermes counts those in the row's `transcript_revision`) or a new
// conversation starts the chat's history over.
//
// Hermes adds columns as it goes (`_schema_history.py`), and a host can run a
// release from before any of them, so rows are read by column name and a
// column the database lacks reads as Hermes' own default.
//
// What it costs Hermes: two small reads every checkEvery, only while a
// browser is attached; the whole conversation is read once per attachment.
const checkEvery = 700 * time.Millisecond

// Conversations is Hermes' reader under the contract.
type Conversations struct {
	// State is Hermes' database, `~/.hermes/state.db` or
	// `$HERMES_HOME/state.db`.
	State string
}

var (
	_ chat.Follower = Conversations{}
	_ chat.Pager    = Conversations{}
)

// Follow implements chat.Follower.
func (h Conversations) Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error {
	f := &follower{
		source: h, session: session, entryMax: entryMax, tail: asks.Older != nil,
		out: &chat.Outbox{EntryMax: entryMax, BatchMax: batchMax, Emit: emit, Reset: true},
	}
	defer f.close()
	ticker := time.NewTicker(checkEvery)
	defer ticker.Stop()
	for {
		f.check(ctx)
		select {
		case <-ctx.Done():
			return nil
		case before := <-asks.Older:
			f.out.AskEarlier(before)
		case <-ticker.C:
		}
	}
}

// follower is one attachment's read of the conversation.
type follower struct {
	source   Conversations
	session  domain.Session
	entryMax int
	// tail is whether the reader asks for older turns.
	tail bool
	// owesTail is a history that starts over and has not been read since: the
	// read that succeeds, not the first tried, is cut to its tail.
	owesTail bool
	out      *chat.Outbox
	db       *sql.DB

	// conversation is the one sent, and sent how far: the last row's id, and
	// how many rows up to it the chat shows.
	conversation conversation
	last         int64
	count        int
	read         *reading
}

func (f *follower) close() {
	if f.db != nil {
		_ = f.db.Close()
	}
}

// check reads what changed and sends it. A database that cannot be read is
// asked again on the next check.
func (f *follower) check(ctx context.Context) {
	f.out.FlushOlder()
	if len(f.out.Pending) > 0 && !f.out.Flush() {
		return
	}
	if f.db == nil {
		db, err := f.source.open()
		if err != nil || db == nil {
			f.out.Flush()
			return
		}
		f.db = db
	}
	conversation, err := f.source.conversation(ctx, f.db, f.session)
	if err != nil {
		// What was owed still goes: a first attachment gets its empty history
		// rather than waiting on one.
		f.out.Flush()
		return
	}
	if !f.continues(ctx, conversation) {
		// Another conversation, or this one rewritten: its history from the top.
		f.last, f.count, f.read = 0, 0, newReading()
		f.out.Restart()
		f.owesTail = f.tail
	}
	f.conversation = conversation
	if len(conversation.ids) > 0 {
		messages, err := f.source.messages(ctx, f.db, conversation.ids, f.last)
		if err != nil {
			f.out.Flush()
			return
		}
		for _, m := range messages {
			for _, entry := range f.read.entries(m, f.entryMax) {
				f.out.Pending = append(f.out.Pending, string(entry))
			}
			f.last = m.id
			if m.active || m.compacted {
				f.count++
			}
		}
	}
	if f.owesTail {
		f.out.KeepEarlier()
		f.owesTail = false
	}
	// The whole history was read at once.
	f.out.HistoryIn()
	f.out.Flush()
}

// continues is whether conversation is the one sent so far, grown at most: the
// same chain or one a compaction carried on, nothing rewritten in place, and
// none of what was sent undone.
func (f *follower) continues(ctx context.Context, conversation conversation) bool {
	if f.read == nil {
		return false
	}
	sent := f.conversation.ids
	if len(conversation.ids) < len(sent) {
		return false
	}
	for i, id := range sent {
		if conversation.ids[i] != id {
			return false
		}
	}
	if len(sent) == 0 {
		return len(conversation.ids) == 0
	}
	if len(conversation.ids) == len(sent) && conversation.revision != f.conversation.revision {
		return false
	}
	shown, err := f.source.shown(ctx, f.db, conversation.ids, f.last)
	return err == nil && shown == f.count
}

// ReadPage implements chat.Pager: the entries of the rows after req.After, a
// row id.
func (h Conversations) ReadPage(session domain.Session, req app.TranscriptPageRequest) (app.TranscriptPage, error) {
	page := app.TranscriptPage{Entries: []string{}, AtEnd: true}
	db, err := h.open()
	if err != nil || db == nil {
		return page, err
	}
	defer func() { _ = db.Close() }()
	ctx := context.Background()
	conversation, err := h.conversation(ctx, db, session)
	if err != nil || len(conversation.ids) == 0 {
		return page, err
	}
	page.Conversation = conversation.ids[0]
	after := req.After
	if req.Conversation != page.Conversation || after < 0 {
		page.Restarted, after = req.Conversation != "" || after != 0, 0
	}
	// The chat's entries depend on the rows before them (a tool's reply
	// pairs with its call), so the rows before the page are read too.
	messages, err := h.messages(ctx, db, conversation.ids, 0)
	if err != nil {
		return app.TranscriptPage{}, err
	}
	read := newReading()
	page.From, page.Next = after, after
	bytes, undecided := 0, heldFrom(messages)
	for _, m := range messages {
		if undecided != 0 && m.id >= undecided {
			break
		}
		entries := read.entries(m, req.EntryMax)
		if m.id <= after {
			continue
		}
		size := 0
		for _, entry := range entries {
			size += len(entry)
		}
		// A row can be two entries: alone on a page it goes past the limit,
		// or a limit of one would never get past it.
		if (req.Limit > 0 && len(page.Entries) > 0 && len(page.Entries)+len(entries) > req.Limit) || (req.BytesMax > 0 && bytes+size > req.BytesMax) {
			page.AtEnd = false
			break
		}
		for _, entry := range entries {
			page.Entries = append(page.Entries, string(entry))
		}
		bytes += size
		page.Next = m.id
	}
	return page, nil
}

// heldFrom is the first row Hermes has yet to show or hide for good, 0 for
// none: a page stops before it, because its cursor never comes back to a row.
// A held row with a later turn's reply after it was left behind by a Hermes
// that died, and holds nothing; a compaction's copy of an earlier reply, or
// its summary, is no later turn's.
func heldFrom(messages []message) int64 {
	var from int64
	read := newReading()
	for _, m := range messages {
		switch {
		case !m.active && !m.compacted, read.copied(m):
		case m.held && from == 0:
			from = m.id
		case m.role == "assistant" && !m.held && !m.summary:
			from = 0
		}
	}
	return from
}
