package terminal

import (
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
)

const streamUnderTest = "66666666-6666-4666-8666-666666666666"

// attachCounting opens id under the browser's stream, and answers what the
// browser was told of its typing.
func (hs *harness) attachCounting(t *testing.T, id uint32, stream string) link.AttachmentInputReceived {
	t.Helper()
	hs.send(t, link.TypeSessionAttach, map[string]any{
		"commandId": "55555555-5555-4555-8555-555555555555", "sessionId": sessionUnderTest,
		"attachmentId": id, "window": 0, "cols": 80, "rows": 24, "inputStream": stream,
	})
	return waitSent(t, hs.sent, func(m link.AttachmentInputReceived) bool { return m.AttachmentID == id })
}

// Keys on their way when a connection dropped were lost, since neither side
// knew how many arrived. The host says so on the next attach.
func TestAnAttachSaysHowMuchOfTheTypingArrived(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	if got := hs.attachCounting(t, 7, streamUnderTest); got.Resumed || got.Bytes != 0 {
		t.Fatalf("a new stream: %+v", got)
	}
	hs.frame(7, []byte("git "))
	hs.frame(7, []byte("pu"))
	waitWritten(t, pty, "git pu")

	if got := hs.attachCounting(t, 8, streamUnderTest); !got.Resumed || got.Bytes != 6 {
		t.Fatalf("the same stream again: %+v", got)
	}
	if got := hs.attachCounting(t, 9, "77777777-7777-4777-8777-777777777777"); got.Resumed || got.Bytes != 0 {
		t.Fatalf("another browser's stream: %+v", got)
	}
}

// A connection that dropped before the browser heard that nobody knows: told a
// known zero on the next one, it typed again what the pane had.
func TestACountNobodyKnowsStaysUnknownUntilAKeyComes(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	for id := uint32(7); id < 9; id++ {
		// Each attach opens a PTY of its own, and the one before is closed.
		pty = fake.NewPTY(false)
		hs.terminals.PTY = pty
		if got := hs.attachCounting(t, id, streamUnderTest); got.Resumed {
			t.Fatalf("attach %d: %+v", id, got)
		}
	}
	hs.frame(8, []byte("y"))
	waitWritten(t, pty, "y")
	if got := hs.attachCounting(t, 9, streamUnderTest); !got.Resumed || got.Bytes != 1 {
		t.Fatalf("after a key: %+v", got)
	}
}

// A tmux client that died left keys in a PTY nobody read. Counted as typed, the
// browser sent only what came after them: a command without its middle.
func TestKeysTypedToAClientThatDiedAreNotCounted(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	hs.attachCounting(t, 7, streamUnderTest)
	hs.frame(7, []byte("rm -rf ."))
	waitWritten(t, pty, "rm -rf .")
	_ = pty.Close()
	waitSent[link.AttachmentClosed](t, hs.sent, nil)

	hs.terminals.PTY = fake.NewPTY(false)
	if got := hs.attachCounting(t, 8, streamUnderTest); got.Resumed {
		t.Fatalf("the browser was told %+v", got)
	}
}

// The browser sends again what the count says is missing, so a key still
// waiting on the attachment before must never be typed after the count.
func TestALaterAttachEndsTheTypingOfTheOneBefore(t *testing.T) {
	pty := fake.NewPTY(true)
	hs := newHarness(t, pty, nil, nil)
	hs.attachCounting(t, 7, streamUnderTest)
	late := hs.h.attachmentByID(7)
	hs.frame(7, []byte("stuck"))

	got := hs.attachCounting(t, 8, streamUnderTest)
	late.Frame([]byte("late"))
	if hs.h.attachmentByID(7) != nil {
		t.Fatal("the attachment before still types")
	}
	waitSent(t, hs.sent, func(m link.AttachmentClosed) bool { return m.AttachmentID == 7 })
	if want := int64(len(pty.Written())); got.Bytes != want {
		t.Fatalf("told %d bytes, the pane took %d", got.Bytes, want)
	}
}

// Two attaches of one stream can finish opening in either order: the one that
// arrived last is the browser's, whichever is slower.
func TestAnOlderAttachThatOpensLateGivesWay(t *testing.T) {
	var streams typedStreams
	key := typedKey{session: sessionUnderTest, stream: streamUnderTest}
	older, newer := streams.arrive(), streams.arrive()
	if _, ok := streams.claim(key, &attachment{typed: newTyping()}, newer); !ok {
		t.Fatal("the newer attach was refused")
	}
	if _, ok := streams.claim(key, &attachment{typed: newTyping()}, older); ok {
		t.Fatal("the older attach took the stream back")
	}
}

// A paste cut off half way left a write stuck on its PTY for good, and every
// attach on the host then waited for it, the link's read loop with them.
func TestAStuckPasteHoldsNoOtherTerminalBack(t *testing.T) {
	pty := fake.NewPTY(false)
	pty.Stuck = make(chan struct{})
	t.Cleanup(func() { close(pty.Stuck) })
	hs := newHarness(t, pty, nil, nil)
	hs.attachCounting(t, 7, streamUnderTest)
	hs.frame(7, []byte("a long paste"))
	for hs.h.attachmentByID(7).typed.settling() != typedDrain {
		time.Sleep(time.Millisecond)
	}
	hs.send(t, link.TypeSessionDetach, map[string]any{"sessionId": sessionUnderTest, "attachmentId": 7})

	hs.attachCounting(t, 8, "77777777-7777-4777-8777-777777777777")
	// Nobody can say what the pane has of the paste, so it is not resumed.
	if got := hs.attachCounting(t, 9, streamUnderTest); got.Resumed || got.Bytes != 0 {
		t.Fatalf("the stuck stream again: %+v", got)
	}
	hs.attachCounting(t, 10, "88888888-8888-4888-8888-888888888888")
}
