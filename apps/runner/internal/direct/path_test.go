package direct_test

import (
	"context"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
)

type fakeChannel struct {
	closed int
	// err is what every Send returns: a channel that has closed.
	err error
}

func (c *fakeChannel) Send(context.Context, []byte) error { return c.err }
func (c *fakeChannel) Close()                             { c.closed++ }

// queued collects what the path hands the PTY, in order.
type queued struct{ frames []string }

func (q *queued) take(frame []byte) bool {
	q.frames = append(q.frames, string(frame))
	return true
}

func (q *queued) joined() string {
	out := ""
	for _, f := range q.frames {
		out += f
	}
	return out
}

// The transition table: one offer, output on the channel only once it opens,
// the offset being every byte the link carried before it.
func TestAPathMovesOutputAtTheOffsetItCounted(t *testing.T) {
	var p direct.Path
	if p.Output(make([]byte, 5)) != nil {
		t.Fatal("output went to a channel before any was offered")
	}
	if !p.Offer() || p.Offer() {
		t.Fatal("want exactly one offer per attachment")
	}
	ch := &fakeChannel{}
	if !p.Negotiated(ch) {
		t.Fatal("a negotiating path refused its peer")
	}
	if p.Output(make([]byte, 3)) != nil {
		t.Fatal("output went to the channel before it opened")
	}
	offset, ok := p.Opened(ch)
	if !ok || offset != 8 {
		t.Fatalf("opened at %d (%v), want after the 8 bytes the link carried", offset, ok)
	}
	if p.Output(make([]byte, 4)) != ch {
		t.Fatal("output after the switch did not go to the channel")
	}
}

// A fallback is final: output and input stay on the link, a later offer is
// refused, held channel input is dropped and late channel input goes nowhere.
func TestAFallbackIsFinal(t *testing.T) {
	var p direct.Path
	var q queued
	p.Offer()
	ch := &fakeChannel{}
	p.Negotiated(ch)
	p.Opened(ch)
	p.ChannelInput([]byte("held"), 1024, q.take)
	if carried := p.Closed(); !carried {
		t.Fatal("a channel that carried output was not reported as such")
	}
	if p.Output(make([]byte, 1)) != nil {
		t.Fatal("output went to a closed channel")
	}
	if p.Offer() {
		t.Fatal("a path that fell back took a second offer")
	}
	p.InputMoved(0, q.take)
	p.ChannelInput([]byte("late"), 1024, q.take)
	p.LinkInput([]byte("typed"), q.take)
	if got := q.joined(); got != "typed" {
		t.Fatalf("the PTY got %q after the fallback, want only the link's input", got)
	}
}

// A closed channel that never carried output needs no repaint.
func TestAChannelThatNeverOpenedCarriedNothing(t *testing.T) {
	var p direct.Path
	p.Offer()
	if p.Closed() {
		t.Fatal("a channel that never opened was reported as having carried output")
	}
}

// A peer that arrives after the path ended is not kept: the caller closes it.
func TestAPeerAfterTheEndIsRefused(t *testing.T) {
	var p direct.Path
	p.Offer()
	p.Closed()
	if p.Negotiated(&fakeChannel{}) {
		t.Fatal("a path that ended took a peer")
	}
}

// Closing the attachment closes the peer, open or still negotiating.
func TestClosingThePathClosesItsPeer(t *testing.T) {
	var p direct.Path
	p.Offer()
	ch := &fakeChannel{}
	p.Negotiated(ch)
	p.Close()
	if ch.closed != 1 {
		t.Fatalf("the peer was closed %d times", ch.closed)
	}
}

// Channel input past the hold limit is refused rather than buffered.
func TestChannelInputPastTheLimitIsRefused(t *testing.T) {
	var p direct.Path
	var q queued
	if !p.ChannelInput([]byte("abc"), 4, q.take) {
		t.Fatal("input within the limit was refused")
	}
	if p.ChannelInput([]byte("de"), 4, q.take) {
		t.Fatal("input past the limit was held")
	}
}
