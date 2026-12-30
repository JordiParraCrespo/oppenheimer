package chat

import (
	"encoding/json"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// A conversation sent tail first: an attach sends the last turns, and the
// console asks for the ones before them as the reader scrolls up. A long
// conversation was otherwise megabytes sent and parsed to draw its end.
const (
	// TailTurns is how many turns an attach sends as the history: what the
	// chat draws before the reader scrolls.
	TailTurns = 40
	// OlderTurns is how many turns each older page holds.
	OlderTurns = 40
	// OlderSendMax is about how much one older page sends: a page stops
	// before the turn that would take it past, and a turn longer than that
	// on its own is cut.
	OlderSendMax = 2 << 20
)

// olderPage is a page of older turns asked for and not yet all sent.
type olderPage struct {
	pending []string
	// before is where the page starts, which its last batch says.
	before int64
	asked  bool
}

// Asked is whether an older page is still on its way.
func (o *Outbox) Asked() bool { return o.older.asked }

// SendOlder sends a page of older turns, which starts at before.
func (o *Outbox) SendOlder(entries []string, before int64) {
	o.older = olderPage{pending: entries, before: before, asked: true}
	o.FlushOlder()
}

// FlushOlder sends what is left of the page asked for, in batches marked
// older, the last with where the page starts. A batch the link refuses is
// offered again on the next check.
func (o *Outbox) FlushOlder() {
	for o.older.asked {
		n := o.Fits(o.older.pending)
		batch := app.ChatBatch{Older: app.HistoryMore, Entries: o.older.pending[:n]}
		last := n == len(o.older.pending)
		if last {
			batch.Older, batch.Before = app.HistoryEnd, o.older.before
		}
		if o.Emit(batch) != nil {
			return
		}
		o.older.pending = o.older.pending[n:]
		if last {
			o.older = olderPage{}
		}
	}
}

// Restart owes the console the history from its start again: what was still
// to send of another is dropped.
func (o *Outbox) Restart() {
	o.Pending, o.Reset, o.Before, o.History = nil, true, 0, HistoryComing
	o.older, o.earlier = olderPage{}, nil
}

// earlierEntry is an entry of the history kept for the console to ask for.
type earlierEntry struct {
	raw string
	// opens is whether a turn opens with it.
	opens bool
}

// KeepEarlier is for a follower that has just read a whole conversation into
// Pending, after a Restart: only its last turns are left to send, and the
// entries before them wait to be asked for (AskEarlier), each known by how
// many of the conversation's come before it. A subagent's entries, and what is
// no line of the conversation, are all sent.
func (o *Outbox) KeepEarlier() {
	var own []earlierEntry
	at := make([]int, len(o.Pending))
	for i, raw := range o.Pending {
		opens, belongs := turnPlace(raw)
		if at[i] = len(own); belongs {
			own = append(own, earlierEntry{raw: raw, opens: opens})
		} else {
			at[i] = len(o.Pending)
		}
	}
	start := pageFrom(own, len(own), TailTurns)
	if start == 0 {
		return
	}
	tail := make([]string, 0, len(o.Pending)-start)
	for i, raw := range o.Pending {
		if at[i] >= start {
			tail = append(tail, raw)
		}
	}
	o.Pending, o.Before, o.earlier = tail, int64(start), own[:start:start]
}

// AskEarlier sends the turns before before, of the ones KeepEarlier kept. One
// it cannot answer is answered with an empty page that says nothing is
// older, and a page already on its way is not asked again.
func (o *Outbox) AskEarlier(before int64) {
	if o.Asked() {
		return
	}
	if before <= 0 || before > int64(len(o.earlier)) {
		o.SendOlder(nil, 0)
		return
	}
	start := pageFrom(o.earlier, int(before), OlderTurns)
	page := make([]string, 0, int(before)-start)
	for _, entry := range o.earlier[start:before] {
		page = append(page, entry.raw)
	}
	o.SendOlder(page, int64(start))
}

// pageFrom is where the page of entries that ends before end starts: turns
// turns back, or fewer once it would send more than OlderSendMax.
func pageFrom(entries []earlierEntry, end, turns int) int {
	size, opened := 0, -1
	for i := end - 1; i >= 0; i-- {
		size += len(entries[i].raw)
		if size > OlderSendMax && i < end-1 {
			if opened < 0 {
				return i + 1
			}
			return opened
		}
		if entries[i].opens {
			opened = i
			if turns--; turns == 0 {
				return i
			}
		}
	}
	return 0
}

// turnPlace is whether an encoded entry opens a turn (what the person said, not
// a call's result, a stop or a summary), and whether it belongs to the
// session's own conversation at all.
func turnPlace(raw string) (opens, own bool) {
	var entry struct {
		Type             string `json:"type"`
		IsSidechain      bool   `json:"isSidechain"`
		IsCompactSummary bool   `json:"isCompactSummary"`
		Message          struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
	}
	if json.Unmarshal([]byte(raw), &entry) != nil || entry.IsSidechain || (entry.Type != "user" && entry.Type != "assistant") {
		return false, false
	}
	if entry.Type != "user" || entry.IsCompactSummary {
		return false, true
	}
	var text string
	if json.Unmarshal(entry.Message.Content, &text) == nil {
		return text != Interrupted, true
	}
	var blocks []struct {
		Type string `json:"type"`
	}
	if json.Unmarshal(entry.Message.Content, &blocks) != nil {
		return false, true
	}
	for _, block := range blocks {
		if block.Type == "tool_result" {
			return false, true
		}
	}
	return len(blocks) > 0, true
}
