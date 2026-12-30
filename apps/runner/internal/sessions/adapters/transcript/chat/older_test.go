package chat

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// kept is an outbox whose follower has just read a conversation of n turns,
// each a prompt and a reply of size bytes, and what it has sent since.
func kept(n, size int) (*Outbox, *[]app.ChatBatch) {
	sent := &[]app.ChatBatch{}
	o := &Outbox{EntryMax: 1 << 30, BatchMax: 256, Emit: func(batch app.ChatBatch) error {
		*sent = append(*sent, batch)
		return nil
	}}
	o.Restart()
	for i := range n {
		o.Pending = append(o.Pending,
			fmt.Sprintf(`{"type":"user","uuid":"p%d","message":{"content":[{"type":"text","text":"Go"}]}}`, i),
			fmt.Sprintf(`{"type":"assistant","uuid":"a%d","message":{"content":[{"type":"text","text":"%s"}]}}`, i, strings.Repeat("z", size)))
	}
	return o, sent
}

// ask is the page before before, and where it starts.
func ask(o *Outbox, sent *[]app.ChatBatch, before int64) (entries []string, start int64) {
	*sent = nil
	o.AskEarlier(before)
	for _, batch := range *sent {
		entries, start = append(entries, batch.Entries...), batch.Before
	}
	return entries, start
}

// What breaks this: a page of a few long replies far past what the link should
// carry at once, or a turn too long for one page with its first lines lost.
func TestAPageOfLongTurnsStopsAtWhatItMaySend(t *testing.T) {
	for name, size := range map[string]int{"a few turns to a page": 600 << 10, "a turn over the limit": OlderSendMax + 1} {
		t.Run(name, func(t *testing.T) {
			o, sent := kept(50, size)
			whole := slices.Clone(o.Pending)
			o.KeepEarlier()
			got, before := o.Pending, o.Before
			for before > 0 {
				page, start := ask(o, sent, before)
				bytes := 0
				for _, entry := range page {
					bytes += len(entry)
				}
				if len(page) == 0 || start >= before || (bytes > OlderSendMax && len(page) > 1) {
					t.Fatalf("the page before %d is %d entries of %d bytes from %d", before, len(page), bytes, start)
				}
				got, before = append(page, got...), start
			}
			if !slices.Equal(got, whole) {
				t.Fatalf("the pages hold %d entries of %d", len(got), len(whole))
			}
		})
	}
}

// What breaks this: a call's result, a stop or a summary counted as a turn,
// so an attach shows a few of them; or a subagent's line kept back, which
// nothing asks for.
func TestOnlyWhatThePersonSaidOpensATurn(t *testing.T) {
	o, _ := kept(41, 1)
	const subagent = `{"type":"user","isSidechain":true,"message":{"content":"look around"}}`
	o.Pending = slices.Insert(o.Pending, 3,
		`{"type":"user","message":{"content":[{"type":"tool_result"}]}}`,
		`{"type":"user","message":{"content":"`+Interrupted+`"}}`,
		`{"type":"user","isCompactSummary":true,"message":{"content":"compacted"}}`)
	o.Pending = slices.Insert(o.Pending, 1, subagent)
	o.KeepEarlier()
	if o.Before != 2 || o.Pending[0] != subagent || !strings.Contains(o.Pending[1], `"p1"`) {
		t.Fatalf("the tail starts at %d with %v", o.Before, o.Pending[:2])
	}
}

// What breaks this: an ask past what was kept, from a console that holds a
// conversation since rewritten, answered with silence it waits on for ever;
// and a page the link refused halfway, sent short.
func TestEveryAskIsAnsweredWhole(t *testing.T) {
	o, sent := kept(100, 1)
	o.KeepEarlier()
	if page, start := ask(o, sent, o.Before+1); len(page) != 0 || start != 0 || len(*sent) != 1 || (*sent)[0].Older != app.HistoryEnd {
		t.Fatalf("an ask past the tail got %v", *sent)
	}
	o.BatchMax = 10
	emit, refused := o.Emit, false
	o.Emit = func(batch app.ChatBatch) error {
		if len(*sent) == 3 && !refused {
			refused = true
			return errors.New("the link is full")
		}
		return emit(batch)
	}
	page, _ := ask(o, sent, o.Before)
	if len(page) != 30 {
		t.Fatalf("%d entries left before the refusal", len(page))
	}
	o.FlushOlder()
	n := 0
	for _, batch := range *sent {
		n += len(batch.Entries)
	}
	if n != 80 || (*sent)[len(*sent)-1].Before != 40 {
		t.Fatalf("the page is %d entries from %d", n, (*sent)[len(*sent)-1].Before)
	}
}
