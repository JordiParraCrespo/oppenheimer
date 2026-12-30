package transcript

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A conversation read one page at a time on request (`transcript.read`),
// for a reader with no browser
// attached: a bot, the `opp` CLI, an MCP client. The entries are the ones
// Follow sends the chat view; a page is addressed by the conversation's name
// and a byte offset where one of its lines starts, which the control plane
// hands back as an opaque cursor.

// ReadPage implements app.Transcripts. Without a conversation the page is
// the tail: the last turns of a transcript that can be cut at a turn's
// opening (chat.TurnCutter), as many as reach its end within the page's
// bounds, and the whole conversation from its start otherwise. With the
// conversation a page was read from, the lines after req.After. A cursor
// for another conversation, past the file's end or not where a line starts
// (the CLI replaced the file) is read from the start, Restarted. The control
// plane relies on that to read from the start until the link has a field for
// it: it names a conversation no file is called (TRANSCRIPT_START_CONVERSATION)
// and drops the Restarted that comes back. Only whole lines are read: one the
// CLI is still writing waits for the next page.
func (r *Reader) ReadPage(session domain.Session, req app.TranscriptPageRequest) (app.TranscriptPage, error) {
	agent := r.agents[session.Agent]
	if own, ok := agent.(chat.Pager); ok {
		return own.ReadPage(session, req)
	}
	source, ok := agent.(chat.Source)
	if !ok {
		return app.TranscriptPage{}, app.ErrNoChat
	}
	find, ok := source.Finder(session)
	if !ok {
		return app.TranscriptPage{}, app.ErrNoChat
	}
	empty := app.TranscriptPage{Entries: []string{}, AtEnd: true}
	path := find()
	if path == "" {
		return empty, nil
	}
	info, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		return empty, nil
	}
	if err != nil {
		return app.TranscriptPage{}, err
	}
	size, conversation := info.Size(), conversationName(path)
	read := func(start int64, inside bool) (app.TranscriptPage, error) {
		t := source.Transcriber()
		paged, ok := source.(chat.PageSource)
		if ok {
			t = paged.PageTranscriber()
		}
		readsFile(t, path)
		// The tail opens on its own turn: how the one before it ended is that
		// turn's, which the page does not have.
		if ok && start > 0 && req.Conversation != "" {
			if err := readLineBefore(path, start, t, req.EntryMax); err != nil {
				return app.TranscriptPage{}, err
			}
		}
		page, err := readPage(path, start, size, info.ModTime(), t, req)
		page.Partial = page.Partial || inside && !chat.ReadsLinesAlone(t)
		page.Conversation = conversation
		return page, err
	}

	if req.Conversation == "" {
		cut, ok := source.(chat.TurnCutter)
		if !ok {
			return read(0, false)
		}
		// The fewest turns back that still reach the end, from chat.TailTurns
		// down: a page that stops short of the end is not its tail.
		for turns := chat.TailTurns; ; turns /= 2 {
			start, inside, err := pageStart(path, size, turns, cut.OpensTurn)
			if err != nil {
				return app.TranscriptPage{}, err
			}
			page, err := read(start, inside)
			if err != nil || page.AtEnd || turns <= 1 {
				return page, err
			}
		}
	}
	if req.Conversation != conversation || req.After < 0 || req.After > size ||
		(req.After > 0 && !lineStartsAt(path, req.After)) {
		page, err := read(0, false)
		page.Restarted = true
		return page, err
	}
	return read(req.After, req.After > 0)
}

// readLineBefore has t read the line that ends where a page starts, whose
// entries the page before has: what the page opens on may depend on it.
func readLineBefore(path string, start int64, t chat.Transcriber, entryMax int) error {
	back, err := openLinesBack(path, start)
	if err != nil {
		return err
	}
	defer back.Close()
	before, ok, err := back.Next()
	if ok {
		lineAt(t, before.at, before.text, entryMax)
	}
	return err
}

// conversationName is what a conversation is called on the link: a digest
// of where its file is, so a new file (the agent cleared the conversation,
// or the person started another) is a new name and the path never leaves
// the host.
func conversationName(path string) string {
	sum := sha256.Sum256([]byte(path))
	return hex.EncodeToString(sum[:8])
}

// readPage reads the file's whole lines forward from start, up to size (its
// length when the read began), with a fresh transcriber t: at most one
// Follow read's worth (followReadMax), and stopping before the line whose
// entries would take the page past its bounds, though never before a first
// line, so a cursor always moves. What a page holds and where it ends is
// pageTally's (`page_tally.go`).
//
// A transcriber that holds lines back (one whose agent's reply arrives in
// chunks) is asked for them at the end only once the file has been quiet as
// long as the chat view waits, by its last write: a reply still being
// written is not cut in two. Whatever it still holds is not on the page,
// which then ends after the last line that left it holding nothing, so the
// next page reads those lines again whole; AtEnd still says the read
// reached the end of what is written.
func readPage(path string, start, size int64, modified time.Time, t chat.Transcriber, req app.TranscriptPageRequest) (app.TranscriptPage, error) {
	page := app.TranscriptPage{Entries: []string{}, From: start, Next: start}
	file, err := os.Open(path) //nolint:gosec // the conversation's own file, found by the source's finder
	if err != nil {
		return page, err
	}
	defer func() { _ = file.Close() }()
	if _, err := file.Seek(start, io.SeekStart); err != nil {
		return page, err
	}
	lines := bufio.NewReaderSize(io.LimitReader(file, size-start), 64<<10)

	p := newPageTally(start, req)
	_, p.byLine = t.(chat.LineEntries)
	full, atEnd := false, false
	for p.next-start < followReadMax {
		line, whole, err := nextLine(lines, lineReadMax)
		if err != nil {
			return page, err
		}
		if !whole {
			atEnd = true
			break
		}
		var out [][]byte
		if !line.long {
			out = lineAt(t, p.next, line.text, req.EntryMax)
		}
		if !p.line(out, line.long, line.size, t.Holds()) {
			full = true
			break
		}
	}
	if atEnd && t.Holds() {
		out := t.Quiet(time.Since(modified), req.EntryMax)
		if !p.quiet(out, t.Holds()) {
			full, atEnd = true, false
		}
	}
	if p.finish(t.Holds(), atEnd) {
		page.Partial = true
	}
	page.Entries, page.Dropped, page.Next = p.entries, p.dropped, p.next
	page.AtEnd = atEnd && !full
	return page, nil
}

// pageLine is one whole line of a conversation file, without its newline.
type pageLine struct {
	text []byte
	// size is the bytes it takes in the file, its newline included.
	size int64
	// long is a line over the most one read holds, read past and not kept.
	long bool
}

// nextLine reads the next whole line, keeping at most max bytes of it;
// false when the file ends before its newline, a line still being written.
func nextLine(r *bufio.Reader, max int) (pageLine, bool, error) {
	var line pageLine
	for {
		chunk, err := r.ReadSlice('\n')
		line.size += int64(len(chunk))
		if !line.long {
			if len(line.text)+len(chunk) > max {
				line.long, line.text = true, nil
			} else {
				line.text = append(line.text, chunk...)
			}
		}
		switch {
		case err == nil:
			if !line.long {
				line.text = line.text[:len(line.text)-1]
			}
			return line, true, nil
		case errors.Is(err, bufio.ErrBufferFull):
		case errors.Is(err, io.EOF):
			return pageLine{}, false, nil
		default:
			return pageLine{}, false, err
		}
	}
}
