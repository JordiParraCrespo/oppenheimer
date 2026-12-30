package transcript

import (
	"errors"
	"io"
	"math"
	"os"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// A conversation sent tail first: an attach sends the last turns, and the
// console asks for the turns before an offset as the reader scrolls up. A long
// conversation was otherwise megabytes read, previewed, sent and parsed to draw
// its end.
const (
	// tailTurns is how many turns an attach sends as the history: what the
	// chat draws before the reader scrolls.
	tailTurns = 40
	// olderTurns is how many turns each older page holds.
	olderTurns = 40
	// olderSendMax is about how much one older page sends: a page stops
	// before the turn that would take it past, and a turn longer than that
	// on its own is cut at a line.
	olderSendMax = 2 << 20
	// olderReadMax is how far back one older page reads: what it sends is a
	// small part of a transcript full of screenshots, so this is well past
	// olderSendMax, and still a moment's read.
	olderReadMax = 32 << 20
	// lineReadMax is the longest line read whole: one of screenshots can be
	// several reads long, and nothing an agent writes is near this.
	lineReadMax = 64 << 20
)

// pageStart is where the page of a transcript that ends at end begins: the
// line that opens its turns-th turn from the end, looked for about one read's
// worth back (`followReadMax`). With fewer turns in that read, the earliest one that
// opens there; with none, the first whole line in it; at the start of the
// file, 0. A cut is only ever before a turn's opening where one was found, so
// a tool call is not sent without its result.
func pageStart(path string, end int64, turns int, opens func(line, before []byte) bool) (int64, error) {
	back, err := openTurnsBack(path, end, opens)
	if err != nil {
		return 0, err
	}
	defer back.Close()
	first, earliest, found := end, int64(0), 0
	for {
		got, ok, err := back.Next()
		if err != nil || !ok {
			return 0, err
		}
		if end-got.at > followReadMax && first < end {
			break
		}
		first = got.at
		if !got.opens {
			continue
		}
		earliest = got.at
		if found++; found == turns {
			break
		}
	}
	if found > 0 {
		return earliest, nil
	}
	return first, nil
}

// olderPage is a page of older turns asked for and not yet all sent.
type olderPage struct {
	pending []string
	// before is where the page starts, which its last batch says.
	before int64
	asked  bool
}

// askOlder reads the turns before before, the offset the console holds the
// conversation from, into the page to send. An offset this follower cannot
// answer (it sends the whole history, it has not read that far, or it is
// not where a line starts: the file was replaced) is answered with an empty
// page that says nothing is older, and a page already on its way is not
// asked again.
func (f *follower) askOlder(before int64) {
	if f.older.asked {
		return
	}
	f.older = olderPage{asked: true}
	if f.opens == nil || before <= 0 || before > f.offset || !lineStartsAt(f.path, before) {
		return
	}
	f.older.pending, f.older.before = f.readOlder(before)
}

// readOlder reads the olderTurns turns before end, a turn at a time from the
// last, and where the first of them starts. It holds fewer once the next would
// send more than olderSendMax, or once it has read olderReadMax: a page of
// screenshots is short because of what it sends, never of what its lines hold.
// Nothing, and nothing older, when the file cannot be read.
func (f *follower) readOlder(end int64) (entries []string, start int64) {
	back, err := openTurnsBack(f.path, end, f.opens)
	if err != nil {
		return nil, 0
	}
	defer back.Close()
	start = end
	next, _ := lineOf(f.path, end)
	ended := f.opens(next, nil) // whether the turn being read ends where another opens
	var turn []line             // the turn being read, its last line first
	var page [][]string
	sent := 0
	for len(page) < olderTurns {
		got, ok, err := back.Next()
		if err != nil {
			return nil, 0
		}
		opened, far := false, false
		if ok {
			turn = append(turn, got.line)
			opened, far = got.opens, end-got.at >= olderReadMax
			if !opened && !far {
				continue
			}
		}
		if len(turn) == 0 || (far && !opened && len(page) > 0) {
			break
		}
		said, from, size := f.turnEntries(turn, ended, olderSendMax)
		whole := from == turn[len(turn)-1].at
		if len(page) > 0 && (!whole || sent+size > olderSendMax) {
			break
		}
		page, sent, start, turn = append(page, said), sent+size, from, nil
		ended = opened
		// The rest of a turn that was cut is the next page's, before any other.
		if !whole || far || !ok {
			break
		}
	}
	for _, said := range slices.Backward(page) {
		entries = append(entries, said...)
	}
	return entries, start
}

// turnEntries is what the lines of a turn, its last first, send, and where the
// first line it is taken from starts: the turn's own, or, for one that sends
// more than max, the earliest that keeps it under. ended is whether the line
// after them opens another turn.
func (f *follower) turnEntries(turn []line, ended bool, max int) (entries []string, from int64, size int) {
	t := f.fresh()
	said := make([][]string, len(turn))
	say := func(i int, out [][]byte) {
		for _, entry := range out {
			// The status is the conversation's now, never an earlier turn's.
			if len(entry) <= f.EntryMax && !chat.IsStatus(entry) {
				said[i] = append(said[i], string(entry))
			}
		}
	}
	// held is whether the lines before each are still to be said: a cut
	// there would say them twice.
	held := make([]bool, len(turn))
	for i, l := range slices.Backward(turn) {
		held[i] = t.Holds()
		say(i, lineAt(t, l.at, l.text, f.EntryMax))
	}
	if ender, ok := t.(chat.TurnEnder); ok && ended {
		say(0, ender.EndTurn())
	}
	if t.Holds() {
		say(0, t.Quiet(math.MaxInt64, f.EntryMax))
	}
	kept, sends := 0, 0
	for i, l := range turn {
		for _, entry := range said[i] {
			sends += len(entry)
		}
		if held[i] {
			continue
		}
		if sends > max && kept > 0 {
			break
		}
		size, from, kept = sends, l.at, i+1
	}
	for _, lines := range slices.Backward(said[:kept]) {
		entries = append(entries, lines...)
	}
	return entries, from, size
}

// flushOlder sends what is left of the page asked for, in batches marked
// older, the last with where the page starts. A batch the link refuses is
// offered again on the next check.
func (f *follower) flushOlder() {
	for f.older.asked {
		n := f.Fits(f.older.pending)
		batch := app.ChatBatch{Older: app.HistoryMore, Entries: f.older.pending[:n]}
		last := n == len(f.older.pending)
		if last {
			batch.Older, batch.Before = app.HistoryEnd, f.older.before
		}
		if f.Emit(batch) != nil {
			return
		}
		f.older.pending = f.older.pending[n:]
		if last {
			f.older = olderPage{}
		}
	}
}

// lineStartsAt is whether offset is where a line of the file starts.
func lineStartsAt(path string, offset int64) bool {
	data, err := readRange(path, offset-1, offset)
	return err == nil && len(data) == 1 && data[0] == '\n'
}

// readRange is the file's bytes from from to end.
func readRange(path string, from, end int64) ([]byte, error) {
	file, err := os.Open(path) //nolint:gosec // the followed conversation's own file, found by the source's finder
	if err != nil {
		return nil, err
	}
	defer func() { _ = file.Close() }()
	data := make([]byte, end-from)
	n, err := file.ReadAt(data, from)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	return data[:n], nil
}
