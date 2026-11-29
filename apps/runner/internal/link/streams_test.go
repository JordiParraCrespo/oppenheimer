package link

import (
	"sync"
	"testing"
)

type stubStream struct{ credited int }

type otherStream struct{}

func (otherStream) Credit(int) {}
func (otherStream) Stop()      {}

func any2(Stream) bool { return true }

func isStub(st Stream) bool { _, ok := st.(*stubStream); return ok }

func (s *stubStream) Credit(n int) { s.credited += n }
func (s *stubStream) Stop()        {}

// An attachment opened for a link that dropped meanwhile is refused, and a
// drop takes every open one: an id belongs to the link that allocated it, so
// the browser reattaches through the next with a fresh one. The regression
// is a terminal streaming to nobody after a reconnect.
func TestAStreamBelongsToTheLinkThatOpenedIt(t *testing.T) {
	var s Streams
	s.Connected(1)
	a := &stubStream{}
	if _, _, ok := s.Add(7, 1, a); !ok {
		t.Fatal("an open on the live link was refused")
	}
	if _, _, ok := s.Add(8, 0, &stubStream{}); ok {
		t.Fatal("an open for an earlier link was taken")
	}
	if open := s.Disconnected(); len(open) != 1 || open[0] != a {
		t.Fatalf("the drop answered %v, want the one open stream", open)
	}
	if s.Get(7) != nil || s.Live(1) {
		t.Fatal("the drop left the stream or the link live")
	}
	if _, _, ok := s.Add(9, 1, &stubStream{}); ok {
		t.Fatal("an open after the drop was taken")
	}
	s.Connected(2)
	if _, _, ok := s.Add(9, 1, &stubStream{}); ok {
		t.Fatal("an open for the dropped link was taken by the next one")
	}
}

// A drop racing an open never leaves a stream in the table once the drop
// has answered: either the open lands first and the drop takes it, or the
// open is refused. Run under -race.
func TestAnOpenRacingADropNeverOutlivesIt(t *testing.T) {
	for round := 0; round < 200; round++ {
		var s Streams
		s.Connected(1)
		var wg sync.WaitGroup
		wg.Add(2)
		var added bool
		go func() { defer wg.Done(); _, _, added = s.Add(1, 1, &stubStream{}) }()
		var drained []Stream
		go func() { defer wg.Done(); drained = s.Disconnected() }()
		wg.Wait()
		if s.Get(1) != nil {
			t.Fatalf("round %d: a stream outlived the drop (added=%v, drained %d)", round, added, len(drained))
		}
		if added && len(drained) != 1 {
			t.Fatalf("round %d: an open that landed was not handed to the drop", round)
		}
	}
}

// What arrives for a terminal still opening (the browser's first viewport)
// is handed to the open, the newest one only; for one already open there is
// nothing to hold. The regression is a pane stuck at 80x24.
func TestWhatArrivesBeforeTheOpenIsHandedToIt(t *testing.T) {
	var s Streams
	s.Connected(1)
	if !s.Hold(3, "80x24") || !s.Hold(3, "120x40") {
		t.Fatal("a hold for an id still opening was refused")
	}
	_, held, ok := s.Add(3, 1, &stubStream{})
	if !ok || held != "120x40" {
		t.Fatalf("the open took %v, want the newest held value", held)
	}
	if s.Hold(3, "200x50") {
		t.Fatal("a hold for an open id was kept")
	}
	if _, held, _ := s.Add(3, 1, &stubStream{}); held != nil {
		t.Fatalf("a held value was handed out twice: %v", held)
	}
}

// A hang-up that overtakes a dial reaches it: the dial opens nothing and its
// caller closes what it dialled. So does a dial that finishes after its link
// dropped. The regression is a port connection nobody can close.
func TestAHangUpDuringADialClosesWhatItOpens(t *testing.T) {
	var s Streams
	s.Connected(1)
	s.Dialing(4)
	if _, open := s.HangUp(4, any2); open {
		t.Fatal("a dial still running was answered as open")
	}
	if s.Dialed(4, 1, &stubStream{}) {
		t.Fatal("a dial the relay hung up was opened")
	}
	if s.Get(4) != nil {
		t.Fatal("the hung-up dial is in the table")
	}

	s.Dialing(5)
	s.Disconnected()
	if s.Dialed(5, 1, &stubStream{}) {
		t.Fatal("a dial that finished after its link dropped was opened")
	}

	s.Connected(2)
	s.Dialing(6)
	st := &stubStream{}
	if !s.Dialed(6, 2, st) || s.Get(6) != st {
		t.Fatal("a dial on the live link was not opened")
	}
	if got, open := s.HangUp(6, any2); !open || got != st {
		t.Fatal("hanging up an open stream did not hand it back")
	}
}

// Only the stream still under its id is released, so of two callers giving
// up on one, one goes on to close it; and a newer stream under the same id
// is never taken out by the older one's end.
func TestOnlyTheStreamStillUnderItsIdIsReleased(t *testing.T) {
	var s Streams
	s.Connected(1)
	older, newer := &stubStream{}, &stubStream{}
	s.Add(2, 1, older)
	if previous, _, _ := s.Add(2, 1, newer); previous != older {
		t.Fatal("a reopen did not hand back the stream it replaced")
	}
	if s.Release(2, older) {
		t.Fatal("the replaced stream released its successor")
	}
	if !s.Release(2, newer) || s.Release(2, newer) {
		t.Fatal("want exactly one release of the open stream")
	}
}

// A close for one kind of attachment never ends another kind's under the
// same id: each kind had a table of its own before they shared one.
func TestACloseTakesOnlyItsOwnKind(t *testing.T) {
	var s Streams
	s.Connected(1)
	s.Add(5, 1, otherStream{})
	if _, ok := s.Take(5, isStub); ok {
		t.Fatal("a close for a terminal took a tunnel")
	}
	if _, ok := s.HangUp(5, isStub); ok || s.Get(5) == nil {
		t.Fatal("a hang-up for a terminal took a tunnel")
	}
}
