package terminal

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	sessionUnderTest    = "2ec946ef-7204-46ce-a722-6fa5904b371e"
	attachmentUnderTest = 7
)

// harness is the terminal route on a link that is up, as epoch 1, with one
// running session whose attachments open onto pty.
type harness struct {
	h         *Handler
	port      link.Port
	sent      *linktest.Port
	pty       *fake.PTY
	terminals *fake.PTYTerminals
	// interactions counts what Interacted was told.
	interactions atomic.Int32
}

// newHarness is a harness on a recording port; answerer may be nil.
func newHarness(t *testing.T, pty *fake.PTY, gate chan struct{}, answerer *direct.Answerer) *harness {
	t.Helper()
	sent := linktest.NewPort()
	return newHarnessOn(t, sent, sent, pty, gate, answerer)
}

func newHarnessOn(t *testing.T, port link.Port, sent *linktest.Port, pty *fake.PTY, gate chan struct{}, answerer *direct.Answerer) *harness {
	t.Helper()
	terminals := fake.NewPTYTerminals(pty, gate)
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: t.TempDir()},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(context.Background(), app.CreateInput{
		ID: sessionUnderTest, Repo: "acme-labs/xrp-mobile", BaseBranch: "develop", Agent: domain.AgentClaude,
	}); err != nil {
		t.Fatal(err)
	}
	hs := &harness{port: port, sent: sent, pty: pty, terminals: terminals}
	// A pump waiting on a spent credit window never reads the PTY's end, so
	// closing the PTY alone would leave its attachment, and its input pump,
	// running into the next test. Dropping the link stops every one, as it
	// does on a host.
	t.Cleanup(func() {
		_ = pty.Close()
		hs.dropLink()
	})
	hs.h = New(Options{
		Sessions: svc, Conversations: app.NewConversations(app.ConversationsOptions{Sessions: svc}),
		Answerer: answerer, Interacted: func(string) { hs.interactions.Add(1) },
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}, port)
	return hs
}

// send hands the route one message from the control plane.
func (hs *harness) send(t *testing.T, kind string, body map[string]any) {
	t.Helper()
	body["type"] = kind
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	linktest.Deliver(t, hs.h, link.Message{Type: kind, Raw: raw})
}

// frame is the browser's keystrokes under id, dispatched as the link does.
func (hs *harness) frame(id uint32, bytes []byte) {
	if sink, ok := hs.port.Streams().Get(id).(link.FrameSink); ok {
		sink.Frame(bytes)
	}
}

// dropLink is the link going away: every stream in its table is stopped.
func (hs *harness) dropLink() {
	for _, st := range hs.port.Streams().Disconnected() {
		st.Stop()
	}
}

func (hs *harness) attachAs(t *testing.T, id int, readOnly bool) {
	t.Helper()
	hs.send(t, link.TypeSessionAttach, map[string]any{
		"commandId": "55555555-5555-4555-8555-555555555555", "sessionId": sessionUnderTest,
		"attachmentId": id, "window": 0, "cols": 80, "rows": 24, "readOnly": readOnly,
	})
}

// attached opens the attachment under test and waits for it.
func (hs *harness) attached(t *testing.T, readOnly bool) *attachment {
	t.Helper()
	hs.attachAs(t, attachmentUnderTest, readOnly)
	waitUntil(t, "the attachment opened", func() bool { return hs.h.attachmentByID(attachmentUnderTest) != nil })
	return hs.h.attachmentByID(attachmentUnderTest)
}

func (hs *harness) resize(t *testing.T, cols int) {
	hs.send(t, link.TypeSessionResize, map[string]any{
		"sessionId": sessionUnderTest, "attachmentId": attachmentUnderTest, "cols": cols, "rows": 40,
	})
}

func (hs *harness) open() int {
	n := 0
	hs.port.Streams().Each(func(uint32, link.Stream) { n++ })
	return n
}

func waitUntil(t *testing.T, what string, done func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !done() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting until %s", what)
		}
		time.Sleep(time.Millisecond)
	}
}

// waitSent waits for the first message of type T that match accepts.
func waitSent[T any](t *testing.T, port *linktest.Port, match func(T) bool) T {
	t.Helper()
	var found T
	waitUntil(t, "a matching message was sent", func() bool {
		for _, m := range port.Sent() {
			if v, ok := m.(T); ok && (match == nil || match(v)) {
				found = v
				return true
			}
		}
		return false
	})
	return found
}

func waitWritten(t *testing.T, pty *fake.PTY, want string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for pty.Written() != want {
		if time.Now().After(deadline) {
			t.Fatalf("the PTY got %q, want %q", pty.Written(), want)
		}
		time.Sleep(time.Millisecond)
	}
}

// One wedged `tmux attach` client must not stop the read loop, which carries
// every other attachment's keystrokes and the link's pongs. Its queue fills,
// and that attachment alone is closed.
func TestFrameToAWedgedPTYDoesNotBlock(t *testing.T) {
	pty := fake.NewPTY(true)
	hs := newHarness(t, pty, nil, nil)
	hs.attached(t, false)

	returned := make(chan struct{})
	go func() {
		for i := 0; i < 100; i++ {
			hs.frame(attachmentUnderTest, []byte("k"))
		}
		close(returned)
	}()
	select {
	case <-returned:
	case <-time.After(time.Second):
		t.Fatal("Frame blocked on a PTY that takes no input")
	}

	closed := waitSent(t, hs.sent, func(c link.AttachmentClosed) bool { return c.AttachmentID == attachmentUnderTest })
	if closed.Reason != "input stalled" {
		t.Fatalf("closed with %q", closed.Reason)
	}
	if !pty.IsClosed() {
		t.Fatal("the wedged PTY was left open")
	}
	if hs.h.attachmentByID(attachmentUnderTest) != nil {
		t.Fatal("the wedged attachment is still in the table")
	}
}

func TestFramesReachThePTYInOrder(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	hs.attached(t, false)

	// One buffer for every frame, as the read loop reuses its own: each frame
	// must be copied before the next overwrites it.
	frame := make([]byte, 1)
	for i := 0; i < 10; i++ {
		frame[0] = byte('0' + i)
		hs.frame(attachmentUnderTest, frame)
	}
	waitWritten(t, pty, "0123456789")
}

// A watcher's attachment, opened through a read-only share link: tmux is
// asked for a read-only client, and keystrokes that reach the link anyway
// never reach the PTY.
func TestAReadOnlyAttachmentTakesNoInput(t *testing.T) {
	hs := watching(t)
	if !hs.terminals.ReadOnly {
		t.Fatal("tmux was not asked for a read-only client")
	}

	hs.frame(attachmentUnderTest, []byte("rm -rf ~\r"))
	time.Sleep(20 * time.Millisecond)
	if written := hs.pty.Written(); written != "" {
		t.Fatalf("a read-only attachment's PTY got %q", written)
	}
}

// The link drops while tmux attaches. The id belonged to that link — the next
// may give it to another browser — so the PTY is closed, not streamed there.
func TestAttachFinishingAfterDisconnectIsDropped(t *testing.T) {
	pty := fake.NewPTY(false)
	gate := make(chan struct{})
	hs := newHarness(t, pty, gate, nil)

	hs.attachAs(t, attachmentUnderTest, false)
	<-hs.terminals.Entered
	hs.dropLink()
	close(gate)

	waitUntil(t, "the PTY opened for a link that is gone was closed", pty.IsClosed)
	if open := hs.open(); open != 0 {
		t.Fatalf("%d attachments in the table after the link went", open)
	}
}

// heldLanes is a link whose lanes are busy: nothing queued on them runs.
type heldLanes struct {
	*linktest.Port
	mu     sync.Mutex
	queued int
}

func (p *heldLanes) Run(string, link.Body, func()) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.queued++
}

// A resize is an ioctl: it does not wait behind whatever the session's lane
// is doing — a file paste, a slow input.
func TestResizeIsNotQueuedBehindTheLane(t *testing.T) {
	pty := fake.NewPTY(false)
	sent := linktest.NewPort()
	hs := newHarnessOn(t, &heldLanes{Port: sent}, sent, pty, nil, nil)
	hs.attached(t, false)

	hs.resize(t, 120)

	if sizes := pty.Resizes(); len(sizes) != 1 || sizes[0].Cols != 120 {
		t.Fatalf("resizes = %+v, want 120 columns applied at once", sizes)
	}
}

// A resize that arrives while its attach is still opening is not lost: it
// keeps its place behind the attach.
func TestAResizeBeforeItsAttachIsAppliedAfterIt(t *testing.T) {
	pty := fake.NewPTY(false)
	gate := make(chan struct{})
	hs := newHarness(t, pty, gate, nil)

	hs.attachAs(t, attachmentUnderTest, false)
	<-hs.terminals.Entered
	hs.resize(t, 132)
	close(gate)

	waitUntil(t, "the early resize was applied once the attach opened", func() bool {
		sizes := pty.Resizes()
		return len(sizes) == 1 && sizes[0].Cols == 132
	})
}

// inputPumps counts the goroutines writing an attachment's keystrokes.
func inputPumps() int {
	buf := make([]byte, 1<<20)
	for {
		n := runtime.Stack(buf, true)
		if n < len(buf) {
			return strings.Count(string(buf[:n]), "terminal.(*Handler).inputPump(")
		}
		buf = make([]byte, 2*len(buf))
	}
}

// A PTY that ends on its own — the window closed, tmux went — takes its
// input goroutine with it, not only its table entry.
func TestAPTYEndingOnItsOwnStopsItsInputPump(t *testing.T) {
	// An earlier test's cleanup closes its PTY, and that attachment's pump
	// stops a moment later: counted from a baseline that still held it, this
	// one's pump would be miscounted. Every earlier pump ends first.
	waitUntil(t, "the input pumps of earlier tests stopped", func() bool { return inputPumps() == 0 })
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	hs.attached(t, false)
	// The attachment is in the table before its input pump starts.
	waitUntil(t, "the attachment's input pump started", func() bool { return inputPumps() == 1 })

	_ = pty.Close() // Read now returns EOF: the PTY ended, not the host.
	waitSent(t, hs.sent, func(c link.AttachmentClosed) bool {
		return c.AttachmentID == attachmentUnderTest && c.Reason == "pty closed"
	})

	waitUntil(t, "the input pump of an attachment whose PTY ended stopped", func() bool { return inputPumps() == 0 })
}

// waitFramedBytes waits until the link has carried exactly n PTY bytes.
func waitFramedBytes(t *testing.T, sent *linktest.Port, n int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for len(sent.Framed()) != n {
		if time.Now().After(deadline) {
			t.Fatalf("the link carried %d PTY bytes, want %d", len(sent.Framed()), n)
		}
		time.Sleep(time.Millisecond)
	}
}

// The pump reads only while the browser's credit window has room, and the
// browser's `attachment.credit` is what makes room again. A credit routed
// anywhere but the attachment's window leaves the terminal frozen after its
// first screenfuls, for good.
func TestACreditReleasesTheAttachmentsOutput(t *testing.T) {
	pty := fake.NewPTY(false)
	pty.Flood(ReadBuffer)
	hs := newHarness(t, pty, nil, nil)
	hs.attached(t, false)

	waitFramedBytes(t, hs.sent, link.CreditWindow)
	time.Sleep(20 * time.Millisecond)
	if n := len(hs.sent.Framed()); n != link.CreditWindow {
		t.Fatalf("the pump read past a spent window: %d bytes sent", n)
	}

	hs.port.Streams().Credit(attachmentUnderTest, ReadBuffer)
	waitFramedBytes(t, hs.sent, link.CreditWindow+ReadBuffer)
}

// Two browsers on one session type into one idle clock: the throttle is the
// session's, not the attachment's. Keyed by attachment, every extra tab
// would write its own `session.interacted` into the session's log.
func TestTwoAttachmentsOnASessionShareTheInteractionThrottle(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	hs.attached(t, false)
	const second = attachmentUnderTest + 1
	hs.attachAs(t, second, false)
	waitUntil(t, "the second attachment opened", func() bool { return hs.h.attachmentByID(second) != nil })

	hs.frame(attachmentUnderTest, []byte("a"))
	waitUntil(t, "the first keystroke was reported", func() bool { return hs.interactions.Load() == 1 })

	hs.frame(second, []byte("b"))
	waitWritten(t, pty, "ab")
	time.Sleep(20 * time.Millisecond)
	if n := hs.interactions.Load(); n != 1 {
		t.Fatalf("%d interactions after a keystroke in a second tab, want the first only", n)
	}
}

// A bug met by one terminal's loop ended the runner, and with it every other
// terminal. Left to itself the loop would leave a terminal that shows and does
// not type, so the attachment closes and the browser attaches afresh.
func TestABugInOneOfItsLoopsClosesTheAttachment(t *testing.T) {
	hs := newHarness(t, fake.NewPTY(false), nil, nil)
	hs.attached(t, false)
	att := hs.h.attachmentByID(attachmentUnderTest)
	hs.h.run(t.Context(), att, "typing into a terminal", func(context.Context, *attachment) { panic("no pane") })
	closed := waitSent[link.AttachmentClosed](t, hs.sent, nil)
	if closed.AttachmentID != attachmentUnderTest || hs.h.attachmentByID(attachmentUnderTest) != nil {
		t.Fatalf("closed %+v, and it is still open: %v", closed, hs.h.attachmentByID(attachmentUnderTest))
	}
	if !closed.Reattach {
		t.Fatal("the browser is not told to attach again")
	}
}

// A tmux client that dies on its own leaves its window running: a browser told
// that it was gone showed a dead pane until it was reloaded.
func TestATerminalWhoseWindowStillRunsIsAttachedAgain(t *testing.T) {
	for name, gone := range map[string]bool{"only its client ended": false, "its session ended": true} {
		t.Run(name, func(t *testing.T) {
			pty := fake.NewPTY(false)
			hs := newHarness(t, pty, nil, nil)
			hs.attached(t, false)
			if gone {
				_ = hs.terminals.Kill(t.Context(), "opp-"+sessionUnderTest)
			}
			_ = pty.Close()
			if closed := waitSent[link.AttachmentClosed](t, hs.sent, nil); closed.Reattach == gone {
				t.Fatalf("told %+v", closed)
			}
		})
	}
}
