package cli

import (
	"context"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct/directtest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

func writtenTo(p *heldPTY) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return string(p.written)
}

func waitWritten(t *testing.T, p *heldPTY, want string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for writtenTo(p) != want {
		if time.Now().After(deadline) {
			t.Fatalf("the PTY got %q, want %q", writtenTo(p), want)
		}
		time.Sleep(time.Millisecond)
	}
}

func pathMessage(t *testing.T, offset int) link.Message {
	return message(t, "attachment.path", map[string]any{"attachmentId": attachmentUnderTest, "offset": offset})
}

// Keystrokes sent on the channel before the browser says where it switched
// wait for that offset, and then for the link to deliver everything before
// it: the PTY sees them in the order they were typed, whichever path was
// faster.
func TestDirectInputWaitsForTheRelayToCatchUp(t *testing.T) {
	pty := newHeldPTY(false)
	h, _, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)

	// The channel overtakes: "c" arrives before the offset and before the
	// relay's "ab".
	h.directInput(att, []byte("c"))
	h.Message(context.Background(), pathMessage(t, 2))
	h.Frame(context.Background(), attachmentUnderTest, []byte("a"))
	time.Sleep(10 * time.Millisecond)
	if got := writtenTo(pty); got != "a" {
		t.Fatalf("the PTY got %q before the relay delivered the offset's bytes", got)
	}
	h.Frame(context.Background(), attachmentUnderTest, []byte("b"))
	h.directInput(att, []byte("d"))
	waitWritten(t, pty, "abcd")
}

// The same when the relay was ahead: the offset is already reached, so
// channel input goes straight to the PTY.
func TestDirectInputFlowsOnceTheOffsetIsReached(t *testing.T) {
	pty := newHeldPTY(false)
	h, _, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)

	h.Frame(context.Background(), attachmentUnderTest, []byte("ls"))
	h.Message(context.Background(), pathMessage(t, 2))
	h.directInput(att, []byte("\r"))
	waitWritten(t, pty, "ls\r")
}

// A watcher's keystrokes are dropped on the channel as they are on the link.
func TestDirectInputOfAReadOnlyAttachmentIsDropped(t *testing.T) {
	pty := newHeldPTY(false)
	h, _, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), message(t, "session.attach", map[string]any{
		"commandId": "55555555-5555-4555-8555-555555555555", "sessionId": sessionUnderTest,
		"attachmentId": attachmentUnderTest, "window": 0, "cols": 80, "rows": 24, "readOnly": true,
	}))
	waitForAttachment(t, h)
	h.Message(context.Background(), pathMessage(t, 0))
	h.directInput(h.attachmentByID(attachmentUnderTest), []byte("rm -rf ~\r"))
	time.Sleep(20 * time.Millisecond)
	if got := writtenTo(pty); got != "" {
		t.Fatalf("a read-only attachment's PTY got %q", got)
	}
}

// Channel input that piles up while the browser's offset never comes is a
// browser not worth waiting for: the attachment closes, and its browser
// reattaches on the relay.
func TestDirectInputThatOutrunsTheRelayClosesTheAttachment(t *testing.T) {
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)
	chunk := make([]byte, 16<<10)
	for i := 0; i < 5; i++ {
		h.directInput(att, chunk)
	}
	sent.waitFor(t, "attachment.closed", func(m any) bool {
		c, ok := m.(link.AttachmentClosed)
		return ok && c.Reason == "direct input outran the relay"
	})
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
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.direct = testAnswerer(t)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)

	// Output before the switch went to the link and counts into the offset.
	if err := h.sendOutput(context.Background(), att, []byte("before")); err != nil {
		t.Fatal(err)
	}

	browser, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
		"attachmentId": attachmentUnderTest, "sdp": offer, "iceServers": []string{},
	}))
	answer := sent.waitFor(t, "attachment.direct.answer", func(m any) bool {
		_, ok := m.(link.AttachmentDirectAnswer)
		return ok
	}).(link.AttachmentDirectAnswer)
	browser.Accept(t, answer.Sdp)

	path := sent.waitFor(t, "attachment.path", func(m any) bool {
		_, ok := m.(link.AttachmentPath)
		return ok
	}).(link.AttachmentPath)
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

	if got := sent.framed(); got != "before" {
		t.Fatalf("the link carried %q, want only what preceded the switch", got)
	}

	_ = browser.PC.Close()
	deadline = time.Now().Add(10 * time.Second)
	for pty.redrawn() == 0 {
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
	if got := sent.framed(); got != "before back" {
		t.Fatalf("after the fallback the link carried %q", got)
	}
	if h.direct.Peers() != 0 {
		t.Fatalf("the closed channel kept its slot: %d", h.direct.Peers())
	}
	// Late channel input after the fallback goes nowhere.
	h.Message(context.Background(), pathMessage(t, 0))
	h.directInput(att, []byte("late"))
	time.Sleep(10 * time.Millisecond)
	if got := writtenTo(pty); got != "" {
		t.Fatalf("channel input after the fallback reached the PTY: %q", got)
	}
}

// A second offer for an attachment that already has one is refused rather
// than raced, and so is an offer for an attachment that can no longer come:
// the link that would have opened it is gone.
func TestOffersThatCannotBeAnsweredAreRefused(t *testing.T) {
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.direct = testAnswerer(t)

	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	for i := 0; i < 2; i++ {
		h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
			"attachmentId": attachmentUnderTest, "sdp": offer, "iceServers": []string{},
		}))
	}
	sent.waitFor(t, "a refusal of the second offer", func(m any) bool {
		r, ok := m.(link.AttachmentDirectRefused)
		return ok && r.AttachmentID == attachmentUnderTest
	})

	h.Disconnected(1)
	h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
		"attachmentId": 99, "sdp": "v=0", "iceServers": []string{},
	}))
	sent.waitFor(t, "a refusal for an attachment no link will open", func(m any) bool {
		r, ok := m.(link.AttachmentDirectRefused)
		return ok && r.AttachmentID == 99
	})
}

// The capability is offered exactly when the host can answer.
func TestTheHelloNamesTheDirectPathWhenTheHostCanAnswer(t *testing.T) {
	h := &linkHandler{}
	for _, named := range h.capabilities() {
		if named == link.CapabilityAttachmentDirect {
			t.Fatal("a host with no answerer offered the direct path")
		}
	}
	h.direct = testAnswerer(t)
	named := map[string]bool{}
	for _, capability := range h.capabilities() {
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
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)
	closing := &fakeChannel{err: direct.ErrClosed}
	att.path.Offer()
	att.path.Negotiated(closing)
	att.path.Opened(closing)

	if err := h.sendOutput(context.Background(), att, []byte("caught")); err != nil {
		t.Fatalf("a closed channel ended the pump: %v", err)
	}
	if got := sent.framed(); got != "caught" {
		t.Fatalf("the link carried %q, want the read the channel could not", got)
	}
	if pty.redrawn() != 1 {
		t.Fatalf("the client was repainted %d times, want once", pty.redrawn())
	}
	if h.attachmentByID(attachmentUnderTest) != att {
		t.Fatal("the attachment did not survive its channel")
	}
	if err := h.sendOutput(context.Background(), att, []byte(" next")); err != nil || sent.framed() != "caught next" {
		t.Fatalf("the next read did not stay on the link: %v, %q", err, sent.framed())
	}
}

// The relay tells the browser `attached` as it sends the attach, so a quick
// browser's offer can arrive while tmux is still opening the PTY. It waits
// for the attachment rather than refusing it for good.
func TestAnOfferWaitsForAnAttachmentStillOpening(t *testing.T) {
	pty := newHeldPTY(false)
	gate := make(chan struct{})
	h, sent, terminals := newAttachHarness(t, pty, gate)
	h.direct = testAnswerer(t)
	h.Message(context.Background(), attachMessage(t))
	<-terminals.entered

	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
		"attachmentId": attachmentUnderTest, "sdp": offer, "iceServers": []string{},
	}))
	time.Sleep(100 * time.Millisecond)
	close(gate)

	got := sent.waitFor(t, "an answer or a refusal", func(m any) bool {
		switch m.(type) {
		case link.AttachmentDirectAnswer, link.AttachmentDirectRefused:
			return true
		}
		return false
	})
	if refused, ok := got.(link.AttachmentDirectRefused); ok {
		t.Fatalf("the offer was refused while its attachment opened: %s", refused.Reason)
	}
}

// streamsOpen is how many attachments the table holds.
func streamsOpen(h *linkHandler) int {
	open := 0
	h.streams.Each(func(uint32, link.Stream) { open++ })
	return open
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
func openDirect(t *testing.T, h *linkHandler, sent *capturedLink) *directtest.Browser {
	t.Helper()
	browser, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
		"attachmentId": attachmentUnderTest, "sdp": offer, "iceServers": []string{},
	}))
	answer := sent.waitFor(t, "attachment.direct.answer", func(m any) bool {
		_, ok := m.(link.AttachmentDirectAnswer)
		return ok
	}).(link.AttachmentDirectAnswer)
	browser.Accept(t, answer.Sdp)
	sent.waitFor(t, "attachment.path", func(m any) bool {
		_, ok := m.(link.AttachmentPath)
		return ok
	})
	return browser
}

// A dropped link ends every attachment it carried, and the direct channel
// beside each one with it: the control plane freed those ids, so a channel
// left open would keep streaming a pane to a browser no relay admits, and
// hold one of the host's few peer slots.
func TestADroppedLinkStopsItsAttachmentsAndTheirDirectPeers(t *testing.T) {
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.direct = testAnswerer(t)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	openDirect(t, h, sent)

	h.Disconnected(1)

	if !pty.isClosed() {
		t.Fatal("the PTY outlived its link")
	}
	if n := streamsOpen(h); n != 0 {
		t.Fatalf("%d attachments in the table after the link went", n)
	}
	waitPeers(t, h.direct, 0, "after the link dropped")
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
	pty := newHeldPTY(false)
	h, sent, _ := newAttachHarness(t, pty, nil)
	prove, _ := directtest.NewProver(t)
	h.direct = direct.NewAnswerer(direct.Options{Prove: prove, GatherTimeout: time.Second})
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)

	_, offer := directtest.NewBrowser(t, direct.ChannelLabel)
	h.Message(context.Background(), message(t, "attachment.direct.offer", map[string]any{
		"attachmentId": attachmentUnderTest, "sdp": offer, "iceServers": []string{silentSTUN(t)},
	}))
	waitPeers(t, h.direct, 1, "while the answer is gathered")
	h.Message(context.Background(), message(t, "session.detach", map[string]any{
		"commandId": "77777777-7777-4777-8777-777777777777", "sessionId": sessionUnderTest,
		"attachmentId": attachmentUnderTest,
	}))
	deadline := time.Now().Add(2 * time.Second)
	for !pty.isClosed() {
		if time.Now().After(deadline) {
			t.Fatal("the detach never closed the PTY")
		}
		time.Sleep(time.Millisecond)
	}

	waitPeers(t, h.direct, 0, "after the answer for a detached attachment")
	if n := streamsOpen(h); n != 0 {
		t.Fatalf("%d attachments in the table after the detach", n)
	}
	sent.mu.Lock()
	defer sent.mu.Unlock()
	for _, m := range sent.sent {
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
	pty := newHeldPTY(false)
	h, _, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)
	ch := &fakeChannel{}
	att.path.Offer()
	att.path.Negotiated(ch)
	att.path.Opened(ch)

	h.Message(context.Background(), pathMessage(t, 2))
	h.Frame(context.Background(), attachmentUnderTest, []byte("a"))
	h.directInput(att, []byte("c"))
	waitWritten(t, pty, "a")

	h.directClosed(att)
	h.Frame(context.Background(), attachmentUnderTest, []byte("b"))
	h.Frame(context.Background(), attachmentUnderTest, []byte("d"))
	waitWritten(t, pty, "abd")
	time.Sleep(20 * time.Millisecond)
	if got := writtenTo(pty); got != "abd" {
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
	pty := newHeldPTY(false)
	pty.flood(ptyRead)
	h, sent, _ := newAttachHarness(t, pty, nil)
	h.Message(context.Background(), attachMessage(t))
	waitForAttachment(t, h)
	att := h.attachmentByID(attachmentUnderTest)
	waitFramedBytes(t, sent, link.CreditWindow)

	ch := &countingChannel{}
	att.path.Offer()
	att.path.Negotiated(ch)
	att.path.Opened(ch)
	h.Message(context.Background(), message(t, "attachment.credit", map[string]any{
		"attachmentId": attachmentUnderTest, "bytes": link.CreditWindow,
	}))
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
