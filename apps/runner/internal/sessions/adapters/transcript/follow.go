package transcript

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	// followEvery is how often a followed transcript is checked for new
	// lines. The CLI appends a line per message and per tool result, so a
	// chat view a fraction of a second behind the terminal reads as live.
	followEvery = 300 * time.Millisecond
	// followReadMax bounds one check's read, so a long history arrives over
	// several checks instead of all at once.
	followReadMax = 4 << 20
)

// Follow implements app.Transcripts: it sends the conversation's chat
// entries to emit until ctx ends — the history first, under Reset, then each
// line as the CLI appends it. Given asks.Older, the console can ask for older
// turns: a transcript that can be cut at a turn's opening (chat.TurnCutter)
// then sends only its last turns as the history, with Before, and answers
// each offset asked with the turns before it (`follow_older.go`). Without
// it, the whole history, so nothing is ever out of the reader's reach. Given
// asks.Images, a source whose images can be read again (chat.ImageNamer)
// names them in its entries, and each is previewed when asked for
// (`follow_images.go`). An agent whose conversation is not a file of lines
// follows it itself (chat.Follower). A batch emit refuses (the link's queue is full)
// is offered again on the next check, so nothing is skipped.
func (r *Reader) Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error {
	agent := r.agents[session.Agent]
	if own, ok := agent.(chat.Follower); ok {
		return own.Follow(ctx, session, entryMax, batchMax, emit)
	}
	source, ok := agent.(chat.Source)
	if !ok {
		return app.ErrNoChat
	}
	find, ok := source.Finder(session)
	if !ok {
		return app.ErrNoChat
	}
	fresh, images := source.Transcriber, chat.ImageNamer(nil)
	if named, ok := source.(chat.ImageNamer); ok && asks.Images != nil {
		fresh, images = named.NamingTranscriber, named
	}
	f := &follower{
		find: find, fresh: fresh, images: images, previews: r.previews, imageMax: asks.ImageMax, sendImage: asks.Image,
		Outbox: chat.Outbox{EntryMax: entryMax, BatchMax: batchMax, Emit: emit, Reset: true, History: chat.HistoryComing},
	}
	if subs, ok := source.(chat.SubagentSource); ok {
		f.subs = newSubagentFollower(subs, fresh)
	}
	if cut, ok := source.(chat.TurnCutter); ok && asks.Older != nil {
		f.opens = cut.OpensTurn
	}
	f.t = f.fresh()
	if status, ok := source.(chat.StatusSource); ok && r.statusDir != "" {
		f.statusDir = r.statusDir
		f.conversation = func() string { return status.StatusConversation(session) }
	}
	if r.filesDir != "" && chat.ConversationPattern.MatchString(session.ID) {
		f.shared, f.sharedSeen = SharedDir(r.filesDir, session.ID), map[string]bool{}
	}
	ticker := time.NewTicker(followEvery)
	defer ticker.Stop()
	for {
		f.check()
		f.flushOlder()
		f.checkStatus()
		f.checkShared()
		f.checkSubagents()
		f.flushImage()
		select {
		case <-ctx.Done():
			return nil
		case before := <-asks.Older:
			f.askOlder(before)
		case ref := <-f.nextImage(asks.Images):
			f.askImage(ref)
		case <-f.imageDue():
		case <-ticker.C:
		}
	}
}

// lineAt is the entries of the line that starts at at, which t is told when it
// asks.
func lineAt(t chat.Transcriber, at int64, line []byte, max int) [][]byte {
	if placed, ok := t.(chat.LinePlacer); ok {
		placed.LineAt(at)
	}
	return t.Line(line, max)
}

// readsFile tells t the file it reads, when it asks.
func readsFile(t chat.Transcriber, path string) {
	if r, ok := t.(chat.FileReader); ok {
		r.Reads(path)
	}
}

// follower is one conversation's read position.
type follower struct {
	find  func() string
	fresh func() chat.Transcriber
	t     chat.Transcriber
	// grew is when the file last grew, for what the transcriber holds back.
	grew time.Time

	// The outbox holds what was read and not yet sent.
	chat.Outbox

	path    string
	offset  int64
	partial []byte

	// opens tells a line that opens a turn, for a transcript sent tail
	// first; nil sends the whole history (`follow_older.go`).
	opens func(line, before []byte) bool
	// older is the page of older turns asked for, still to send.
	older olderPage

	// images reads an image's line again, for a console that asks for each
	// image; nil sends the previews in the entries. previews keeps the ones
	// made, sendImage answers an ask within imageMax, and image is the answer
	// the link has not taken yet (`follow_images.go`).
	images    chat.ImageNamer
	previews  *previewCache
	imageMax  int
	sendImage func(app.ChatImage) error
	image     *app.ChatImage
	imageSent time.Time

	// statusDir is where each conversation's status is kept, by its name,
	// and conversation the one the session is in now, asked at each check;
	// an empty folder follows none. statusSeen is the version last sent of
	// statusOf's.
	statusDir    string
	conversation func() string
	statusOf     string
	statusSeen   statusVersion

	// shared is the session's folder of files its agent shared, and
	// sharedSeen the entries already sent from it; an empty path follows none.
	shared     string
	sharedSeen map[string]bool

	// subs follows the conversation's subagents, for a source whose
	// subagents keep files of their own; nil follows none.
	subs *subagentFollower
}

// statusVersion tells one write of a status file from the next.
type statusVersion struct {
	mod  time.Time
	size int64
}

// checkStatus sends the conversation's status once it has changed, as an
// entry of its own after the history, so a reconnect's reset never drops
// it and the console always holds the latest one. A batch the link refuses
// is offered again on the next check.
func (f *follower) checkStatus() {
	if f.statusDir == "" || f.History != chat.HistorySent || len(f.Pending) > 0 {
		return
	}
	conversation := f.conversation()
	if !chat.ConversationPattern.MatchString(conversation) {
		return
	}
	if conversation != f.statusOf {
		// Another conversation has a status of its own.
		f.statusOf, f.statusSeen = conversation, statusVersion{}
	}
	status := statusPath(f.statusDir, conversation)
	info, err := os.Stat(status)
	if err != nil || info.Size() > statusEntryMax {
		return
	}
	seen := statusVersion{mod: info.ModTime(), size: info.Size()}
	if seen == f.statusSeen {
		return
	}
	entry, err := os.ReadFile(status) //nolint:gosec // the runner's own state, named by a checked conversation id
	if err != nil || !json.Valid(entry) {
		return
	}
	if f.Emit(app.ChatBatch{Entries: []string{string(entry)}}) == nil {
		f.statusSeen = seen
	}
}

// checkShared sends each file the agent shared that this attachment has not
// sent yet, after the history as the status is: the console places each in
// the conversation by its timestamp. A batch the link refuses is offered
// again on the next check.
func (f *follower) checkShared() {
	if f.shared == "" || f.History != chat.HistorySent || len(f.Pending) > 0 {
		return
	}
	entries, names := sharedEntries(f.shared, f.sharedSeen)
	for len(entries) > 0 {
		n := f.Fits(entries)
		if f.Emit(app.ChatBatch{Entries: entries[:n]}) != nil {
			return
		}
		for _, name := range names[:n] {
			f.sharedSeen[name] = true
		}
		entries, names = entries[n:], names[n:]
	}
}

func (f *follower) check() {
	if len(f.Pending) > 0 && !f.Flush() {
		return
	}
	path := f.find()
	if path == "" {
		// Nothing written yet: say so once, so the view can wait for it.
		if f.Reset && f.path == "" && f.Emit(app.ChatBatch{Reset: true, History: app.HistoryEnd}) == nil {
			f.Reset, f.History = false, chat.HistorySent
			f.path = "-"
		}
		return
	}
	info, err := os.Stat(path)
	if err != nil {
		return
	}
	if path != f.path || info.Size() < f.offset {
		// A new file, or one that shrank: the CLI replaced it, so the
		// history is read again from its start.
		f.path, f.offset, f.partial, f.Reset = path, 0, nil, true
		f.History = chat.HistoryComing
		f.t = f.fresh()
		readsFile(f.t, path)
		f.older = olderPage{}
		if f.subs != nil {
			// The history starts over, and the subagents' with it.
			f.subs.main = ""
		}
	}
	if f.Reset && f.offset == 0 && f.opens != nil && info.Size() > 0 {
		// The history is the tail: the last turns, from the line that opens
		// the first of them.
		start, err := pageStart(path, info.Size(), tailTurns, f.opens)
		if err != nil {
			return
		}
		f.offset, f.Before = start, start
	}
	if info.Size() == f.offset {
		if !f.Reset {
			f.Queue(f.t.Quiet(time.Since(f.grew), f.EntryMax))
		}
		f.readTo(true)
		f.Flush()
		return
	}
	file, err := os.Open(path) //nolint:gosec // a conversation file found by the source's finder
	if err != nil {
		return
	}
	defer func() { _ = file.Close() }()
	if _, err := file.Seek(f.offset, io.SeekStart); err != nil {
		return
	}
	chunk, err := io.ReadAll(io.LimitReader(file, followReadMax))
	if err != nil && !errors.Is(err, io.EOF) {
		return
	}
	at := f.offset - int64(len(f.partial))
	f.offset += int64(len(chunk))
	// The file's own time: a first read finds what was written long ago.
	f.grew = info.ModTime()
	atEnd := f.offset >= info.Size()
	data := append(append([]byte(nil), f.partial...), chunk...)
	end := bytes.LastIndexByte(data, '\n')
	if end < 0 {
		// A line still being written is left for the next check.
		f.partial = data
		f.readTo(atEnd)
		if f.Reset || f.History == chat.HistoryRead {
			f.Flush()
		}
		return
	}
	f.partial = append([]byte(nil), data[end+1:]...)
	for _, line := range bytes.Split(data[:end], []byte{'\n'}) {
		f.Queue(lineAt(f.t, at, line, f.EntryMax))
		at += int64(len(line)) + 1
	}
	f.readTo(atEnd)
	f.Flush()
}

// readTo notes a read of the history that reached the transcript's end,
// once the transcriber holds nothing back for a later quiet: what it holds
// is history still to send.
func (f *follower) readTo(atEnd bool) {
	if atEnd && f.History != chat.HistorySent && !f.t.Holds() {
		f.History = chat.HistoryRead
	}
}
