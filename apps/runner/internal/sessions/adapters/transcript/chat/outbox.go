package chat

import "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

const (
	// batchBytes keeps one batch well under the link's frame limit: the
	// batch rides the control queue, ahead of every pane's output.
	batchBytes = 128 << 10
	// SubagentsMax bounds how many subagents one conversation follows, the
	// newest ones, so a session that has run hundreds sends what matters.
	SubagentsMax = 64
)

// Outbox is the entries one attachment has read and not sent yet. A batch
// the link refuses is offered again, so nothing is skipped.
type Outbox struct {
	EntryMax int
	BatchMax int
	Emit     func(app.ChatBatch) error

	// Pending is what Emit has not taken, offered again before anything newer.
	Pending []string
	// Reset is owed to the next batch: the history starts (again) with it.
	Reset bool
	// History is how far the history a reset started has been sent: the
	// console holds a first load until it is told, since a read slowed by a
	// screenshot's preview would otherwise look like the end of it.
	History History
	// Before is where the history the pending reset sends starts: 0 for
	// the whole of it.
	Before int64

	// older is the page of older turns asked for, still to send.
	older olderPage
	// earlier is the history before the tail (KeepEarlier).
	earlier []earlierEntry
}

// History is how far the history a reset started has been sent.
type History int

const (
	// HistorySent: the history is all sent; what follows is live.
	HistorySent History = iota
	// HistoryComing: more of the history is on its way.
	HistoryComing
	// HistoryRead: the last read reached the transcript's end, which the
	// next batch sent says.
	HistoryRead
)

// marker is what a batch says of the history, `last` when it carries the
// last of the entries pending.
func (h History) marker(last bool) string {
	switch {
	case h == HistorySent:
		return ""
	case h == HistoryRead && last:
		return app.HistoryEnd
	default:
		return app.HistoryMore
	}
}

// HistoryIn says the history has all been read: the last batch of what is
// pending ends it.
func (o *Outbox) HistoryIn() {
	if o.History == HistoryComing {
		o.History = HistoryRead
	}
}

// Queue holds entries for the next batch, leaving out one over EntryMax.
func (o *Outbox) Queue(entries [][]byte) {
	for _, entry := range entries {
		if len(entry) <= o.EntryMax {
			o.Pending = append(o.Pending, string(entry))
		}
	}
}

// Fits is how many of entries, from the first, go in one batch.
func (o *Outbox) Fits(entries []string) int {
	n, size := 0, 0
	for n < len(entries) && n < o.BatchMax && (n == 0 || size+len(entries[n]) <= batchBytes) {
		size += len(entries[n])
		n++
	}
	return n
}

// Flush emits the pending entries in batches, and reports whether all of
// them left. While the history is coming each batch says so, and the last
// one of a read that reached the transcript's end says that, even with no
// entries left to carry.
func (o *Outbox) Flush() bool {
	for len(o.Pending) > 0 || o.Reset || o.History == HistoryRead {
		n := o.Fits(o.Pending)
		marker := o.History.marker(n == len(o.Pending))
		batch := app.ChatBatch{Reset: o.Reset, History: marker, Entries: o.Pending[:n]}
		if o.Reset {
			batch.Before = o.Before
		}
		if err := o.Emit(batch); err != nil {
			return false
		}
		o.Pending, o.Reset, o.Before = o.Pending[n:], false, 0
		if marker == app.HistoryEnd {
			o.History = HistorySent
		}
	}
	o.Pending = nil
	return true
}
