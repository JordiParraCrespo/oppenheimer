package terminal

import (
	"context"
	"net"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct/directtest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
)

// movePath is the browser's `attachment.path`: its input moved to the
// channel after offset bytes on the relay.
func (hs *harness) movePath(t *testing.T, offset int) {
	t.Helper()
	hs.send(t, link.TypeAttachmentPath, map[string]any{"attachmentId": attachmentUnderTest, "offset": offset})
}

// offer is the browser's `attachment.direct.offer` for id.
func (hs *harness) offer(t *testing.T, id int, sdp string, iceServers []string) {
	t.Helper()
	hs.send(t, link.TypeAttachmentDirectOffer, map[string]any{"attachmentId": id, "sdp": sdp, "iceServers": iceServers})
}

// Keystrokes sent on the channel before the browser says where it switched
// wait for that offset, and then for the link to deliver everything before
// it: the PTY sees them in the order they were typed, whichever path was
// faster.
func TestDirectInputWaitsForTheRelayToCatchUp(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	h := hs.h
	att := hs.attached(t, false)

	// The channel overtakes: "c" arrives before the offset and before the
	// relay's "ab".
	h.directInput(att, []byte("c"))
	hs.movePath(t, 2)
	hs.frame(attachmentUnderTest, []byte("a"))
	time.Sleep(10 * time.Millisecond)
	if got := pty.Written(); got != "a" {
		t.Fatalf("the PTY got %q before the relay delivered the offset's bytes", got)
	}
	hs.frame(attachmentUnderTest, []byte("b"))
	h.directInput(att, []byte("d"))
	waitWritten(t, pty, "abcd")
}

// The same when the relay was ahead: the offset is already reached, so
// channel input goes straight to the PTY.
func TestDirectInputFlowsOnceTheOffsetIsReached(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	h := hs.h
	att := hs.attached(t, false)

	hs.frame(attachmentUnderTest, []byte("ls"))
	hs.movePath(t, 2)
	h.directInput(att, []byte("\r"))
	waitWritten(t, pty, "ls\r")
}

// A watcher's keystrokes are dropped on the channel as they are on the link.
func TestDirectInputOfAReadOnlyAttachmentIsDropped(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	att := hs.attached(t, true)
	hs.movePath(t, 0)
	hs.h.directInput(att, []byte("rm -rf ~\r"))
	time.Sleep(20 * time.Millisecond)
	if got := pty.Written(); got != "" {
		t.Fatalf("a read-only attachment's PTY got %q", got)
	}
}

// Channel input that piles up while the browser's offset never comes is a
// browser not worth waiting for: the attachment closes, and its browser
// reattaches on the relay.
func TestDirectInputThatOutrunsTheRelayClosesTheAttachment(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	h, sent := hs.h, hs.sent
	att := hs.attached(t, false)
	chunk := make([]byte, 16<<10)
	for i := 0; i < 5; i++ {
		h.directInput(att, chunk)
	}
	waitSent(t, sent, func(c link.AttachmentClosed) bool { return c.Reason == "direct input outran the relay" })
}

// fakeChannel is a direct channel that is open as far as the path knows.
type fakeChannel struct {
	// err is what every Send returns: a channel that has closed.
	err error
}

func (c *fakeChannel) Send(context.Context, []byte) error { return c.err }
func (c *fakeChannel) Close()                             {}

// testAnswerer is an Answerer that proves itself with a key of its own.
func testAnswerer(t *testing.T) *direct.Answerer {
	t.Helper()
	prove, _ := directtest.NewProver(t)
	return direct.NewAnswerer(direct.Options{Prove: prove})
}

// The whole switch over a real data channel: the offer is answered over the
// link, the channel opens, the host says after which output byte it moved,
// and output from then on reaches the browser on the channel. When the
// channel closes the attachment stays open, back on the link, and the client
// is asked to repaint what the channel may have lost.
func TestAnOfferMovesTheOutputToTheChannel(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, testAnswerer(t))
	h, sent := hs.h, hs.sent
	att := hs.attached(t, false)

	// Output before the switch went to the link and counts into the offset.
	if err := h.sendOutput(context.Background(), att, []byte("before")); err != nil {
		t.Fatal(err)
	}

	browser, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	hs.offer(t, attachmentUnderTest, offer, []string{})
	answer := waitSent[link.AttachmentDirectAnswer](t, sent, nil)
	browser.Accept(t, answer.Sdp)

	path := waitSent[link.AttachmentPath](t, sent, nil)
	if path.Offset != uint64(len("before")) {
		t.Fatalf("output moved after byte %d, want %d", path.Offset, len("before"))
	}

	if err := h.sendOutput(context.Background(), att, []byte("after")); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for string(browser.Bytes()) != "after" {
		if time.Now().After(deadline) {
			t.Fatalf("the browser got %q on the channel, want only what followed the switch", string(browser.Bytes()))
		}
		time.Sleep(time.Millisecond)
	}

	if got := sent.Framed(); got != "before" {
		t.Fatalf("the link carried %q, want only what preceded the switch", got)
	}

	_ = browser.PC.Close()
	deadline = time.Now().Add(10 * time.Second)
	for pty.Redrawn() == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the client was never asked to repaint after the channel closed")
		}
		time.Sleep(time.Millisecond)
	}
	if h.attachmentByID(attachmentUnderTest) != att {
		t.Fatal("the attachment did not survive its channel")
	}
	if err := h.sendOutput(context.Background(), att, []byte(" back")); err != nil {
		t.Fatal(err)
	}
	if got := sent.Framed(); got != "before back" {
		t.Fatalf("after the fallback the link carried %q", got)
	}
	if peers := h.opts.Answerer.Peers(); peers != 0 {
		t.Fatalf("the closed channel kept its slot: %d", peers)
	}
	// Late channel input after the fallback goes nowhere.
	hs.movePath(t, 0)
	h.directInput(att, []byte("late"))
	time.Sleep(10 * time.Millisecond)
	if got := pty.Written(); got != "" {
		t.Fatalf("channel input after the fallback reached the PTY: %q", got)
	}
}

// A second offer for an attachment that already has one is refused rather
// than raced, and so is an offer for an attachment that can no longer come:
// the link that would have opened it is gone.
func TestOffersThatCannotBeAnsweredAreRefused(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, testAnswerer(t))
	sent := hs.sent
	hs.attached(t, false)
	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	for i := 0; i < 2; i++ {
		hs.offer(t, attachmentUnderTest, offer, []string{})
	}
	waitSent(t, sent, func(r link.AttachmentDirectRefused) bool { return r.AttachmentID == attachmentUnderTest })

	hs.dropLink()
	hs.offer(t, 99, "v=0", []string{})
	waitSent(t, sent, func(r link.AttachmentDirectRefused) bool { return r.AttachmentID == 99 })
}

// The capability is offered exactly when the host can answer; the chat and
// the scrollback are offered either way, since every attachment carries them.
func TestTheHelloNamesTheDirectPathWhenTheHostCanAnswer(t *testing.T) {
	without := New(Options{}, nil).Capabilities()
	for _, named := range without {
		if named == link.CapabilityAttachmentDirect {
			t.Fatal("a host with no answerer offered the direct path")
		}
	}
	for _, want := range []string{link.CapabilityAttachmentChat, link.CapabilityAttachmentChatOlder, link.CapabilityAttachmentHistory} {
		if !slices.Contains(without, want) {
			t.Fatalf("capabilities = %v, missing %s", without, want)
		}
	}
	named := map[string]bool{}
	for _, capability := range New(Options{Answerer: testAnswerer(t)}, nil).Capabilities() {
		named[capability] = true
	}
	// The proof is named beside the path: the relay invites only a runner
	// naming both, since the console refuses an unproved channel.
	if !named[link.CapabilityAttachmentDirect] || !named[link.CapabilityAttachmentDirectProof] {
		t.Fatal("a host that can answer did not offer the direct path and its proof")
	}
}

// The channel closing under a send is the path falling back, not the PTY
// ending: the read goes to the link, the pump would carry on, the client is
// repainted, and the attachment stays open. Ending it would reach the
// browser as the session gone.
func TestAChannelThatClosesUnderASendFallsBackToTheLink(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	h, sent := hs.h, hs.sent
	att := hs.attached(t, false)
	closing := &fakeChannel{err: direct.ErrClosed}
	att.path.Offer()
	att.path.Negotiated(closing)
	att.path.Opened(closing)

	if err := h.sendOutput(context.Background(), att, []byte("caught")); err != nil {
		t.Fatalf("a closed channel ended the pump: %v", err)
	}
	if got := sent.Framed(); got != "caught" {
		t.Fatalf("the link carried %q, want the read the channel could not", got)
	}
	if pty.Redrawn() != 1 {
		t.Fatalf("the client was repainted %d times, want once", pty.Redrawn())
	}
	if h.attachmentByID(attachmentUnderTest) != att {
		t.Fatal("the attachment did not survive its channel")
	}
	if err := h.sendOutput(context.Background(), att, []byte(" next")); err != nil || sent.Framed() != "caught next" {
		t.Fatalf("the next read did not stay on the link: %v, %q", err, sent.Framed())
	}
}

// The relay tells the browser `attached` as it sends the attach, so a quick
// browser's offer can arrive while tmux is still opening the PTY. It waits
// for the attachment rather than refusing it for good.
func TestAnOfferWaitsForAnAttachmentStillOpening(t *testing.T) {
	pty := fake.NewPTY(false)
	gate := make(chan struct{})
	hs := newHarness(t, pty, gate, testAnswerer(t))
	hs.attachAs(t, attachmentUnderTest, false)
	<-hs.terminals.Entered

	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	hs.offer(t, attachmentUnderTest, offer, []string{})
	time.Sleep(100 * time.Millisecond)
	close(gate)

	var got any
	waitUntil(t, "the offer was answered or refused", func() bool {
		for _, m := range hs.sent.Sent() {
			switch m.(type) {
			case link.AttachmentDirectAnswer, link.AttachmentDirectRefused:
				got = m
				return true
			}
		}
		return false
	})
	if refused, ok := got.(link.AttachmentDirectRefused); ok {
		t.Fatalf("the offer was refused while its attachment opened: %s", refused.Reason)
	}
}

// waitPeers waits until the answerer holds n peers.
func waitPeers(t *testing.T, a *direct.Answerer, n int, what string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for a.Peers() != n {
		if time.Now().After(deadline) {
			t.Fatalf("%s: %d direct peers, want %d", what, a.Peers(), n)
		}
		time.Sleep(time.Millisecond)
	}
}

// openDirect moves the attachment under test onto a real channel.
func (hs *harness) openDirect(t *testing.T) *directtest.Browser {
	t.Helper()
	sent := hs.sent
	browser, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	hs.offer(t, attachmentUnderTest, offer, []string{})
	answer := waitSent[link.AttachmentDirectAnswer](t, sent, nil)
	browser.Accept(t, answer.Sdp)
	waitSent[link.AttachmentPath](t, sent, nil)
	return browser
}

// A dropped link ends every attachment it carried, and the direct channel
// beside each one with it: the control plane freed those ids, so a channel
// left open would keep streaming a pane to a browser no relay admits, and
// hold one of the host's few peer slots.
func TestADroppedLinkStopsItsAttachmentsAndTheirDirectPeers(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, testAnswerer(t))
	hs.attached(t, false)
	hs.openDirect(t)

	hs.dropLink()

	if !pty.IsClosed() {
		t.Fatal("the PTY outlived its link")
	}
	if n := hs.open(); n != 0 {
		t.Fatalf("%d attachments in the table after the link went", n)
	}
	waitPeers(t, hs.h.opts.Answerer, 0, "after the link dropped")
}

// silentSTUN is a STUN server that never answers, so an answer's candidate
// gathering runs until the answerer's own timeout.
func silentSTUN(t *testing.T) string {
	t.Helper()
	conn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return "stun:" + conn.LocalAddr().String()
}

// A detach that lands while the host is still gathering its answer: the
// answer finishes for an attachment that is gone, and its peer is closed
// rather than kept, nor is the answer sent. Kept, it would hold a peer slot
// and a channel to a browser the relay already let go.
func TestADetachWhileAnOfferIsAnsweredLeavesNoPeerBehind(t *testing.T) {
	pty := fake.NewPTY(false)
	prove, _ := directtest.NewProver(t)
	answerer := direct.NewAnswerer(direct.Options{Prove: prove, GatherTimeout: time.Second})
	hs := newHarness(t, pty, nil, answerer)
	hs.attached(t, false)

	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	hs.offer(t, attachmentUnderTest, offer, []string{silentSTUN(t)})
	waitPeers(t, answerer, 1, "while the answer is gathered")
	hs.send(t, link.TypeSessionDetach, map[string]any{
		"commandId": "77777777-7777-4777-8777-777777777777", "sessionId": sessionUnderTest,
		"attachmentId": attachmentUnderTest,
	})
	deadline := time.Now().Add(2 * time.Second)
	for !pty.IsClosed() {
		if time.Now().After(deadline) {
			t.Fatal("the detach never closed the PTY")
		}
		time.Sleep(time.Millisecond)
	}

	waitPeers(t, answerer, 0, "after the answer for a detached attachment")
	if n := hs.open(); n != 0 {
		t.Fatalf("%d attachments in the table after the detach", n)
	}
	for _, m := range hs.sent.Sent() {
		if _, ok := m.(link.AttachmentDirectAnswer); ok {
			t.Fatal("an answer went out for an attachment that was detached")
		}
	}
}

// A channel that falls back while keystrokes it carried still wait for the
// relay to reach the browser's offset drops them: the browser types on the
// relay again, and releasing them once the relay reached the old offset would
// put them after keystrokes the relay carries next, out of the order typed.
func TestAFallbackWithChannelInputHeldKeepsTheRelaysOrder(t *testing.T) {
	pty := fake.NewPTY(false)
	hs := newHarness(t, pty, nil, nil)
	h := hs.h
	att := hs.attached(t, false)
	ch := &fakeChannel{}
	att.path.Offer()
	att.path.Negotiated(ch)
	att.path.Opened(ch)

	hs.movePath(t, 2)
	hs.frame(attachmentUnderTest, []byte("a"))
	h.directInput(att, []byte("c"))
	waitWritten(t, pty, "a")

	h.directClosed(att)
	hs.frame(attachmentUnderTest, []byte("b"))
	hs.frame(attachmentUnderTest, []byte("d"))
	waitWritten(t, pty, "abd")
	time.Sleep(20 * time.Millisecond)
	if got := pty.Written(); got != "abd" {
		t.Fatalf("the PTY got %q after the fallback, want the relay's keystrokes alone", got)
	}
}

// countingChannel is an open channel that takes every send and counts it.
type countingChannel struct{ sent atomic.Int64 }

func (c *countingChannel) Send(_ context.Context, bytes []byte) error {
	c.sent.Add(int64(len(bytes)))
	return nil
}
func (c *countingChannel) Close() {}

// The bytes a channel carried when it closed will never be credited, so the
// fallback forgets them. Kept in flight, a channel that closed with a full
// window would leave the terminal frozen on the relay it fell back to.
func TestAFallbackGivesBackTheWindowTheChannelSpent(t *testing.T) {
	pty := fake.NewPTY(false)
	pty.Flood(ReadBuffer)
	hs := newHarness(t, pty, nil, nil)
	h, sent := hs.h, hs.sent
	att := hs.attached(t, false)
	waitFramedBytes(t, sent, link.CreditWindow)

	ch := &countingChannel{}
	att.path.Offer()
	att.path.Negotiated(ch)
	att.path.Opened(ch)
	hs.send(t, link.TypeAttachmentCredit, map[string]any{"attachmentId": attachmentUnderTest, "bytes": link.CreditWindow})
	deadline := time.Now().Add(5 * time.Second)
	for ch.sent.Load() != link.CreditWindow {
		if time.Now().After(deadline) {
			t.Fatalf("the channel carried %d bytes, want a whole window", ch.sent.Load())
		}
		time.Sleep(time.Millisecond)
	}

	h.directClosed(att)
	waitFramedBytes(t, sent, 2*link.CreditWindow)
}
