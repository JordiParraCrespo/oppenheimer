package direct

import (
	"context"
	"sync"
)

// Path is the path an attachment's bytes take: the link, or a direct data
// channel to its browser. It owns every rule about it, under one lock, so the
// link handler only hands it bytes and events:
//
//	onLink ──offer──▶ negotiating ──opened──▶ onChannel
//	                       │                      │
//	                       └──────closed──────────┴──▶ fellBack (final)
//
// Output switches when the channel opens, after the bytes already handed to
// the link; that count is the output offset the browser waits for. Input
// switches when the browser says how many keystroke bytes it sent on the
// relay: channel keystrokes are held until the link has delivered that many,
// so the PTY sees them in the order they were typed. A fallback is final:
// the attachment stays on the link, and late channel input is dropped.
//
// The zero Path is an attachment on the link.
type Path struct {
	mu   sync.Mutex
	mode pathMode
	// peer is the negotiated channel, open or not, so closing the attachment
	// abandons a negotiation too.
	peer PathChannel
	// outBytes is every PTY byte handed to the link.
	outBytes uint64
	// inBytes is every keystroke byte the link delivered.
	inBytes uint64
	// inputOffset is where the browser's input moved to the channel; valid
	// once inputKnown.
	inputOffset uint64
	inputKnown  bool
	// held is channel input waiting for the link to reach inputOffset.
	held      [][]byte
	heldBytes int
}

type pathMode int

const (
	pathOnLink pathMode = iota
	pathNegotiating
	pathOnChannel
	pathFellBack
)

// PathChannel is the direct channel as a Path uses it.
type PathChannel interface {
	Send(ctx context.Context, bytes []byte) error
	Close()
}

var _ PathChannel = (*Channel)(nil)

// InputQueue hands one keystroke frame to the PTY's queue and reports whether
// it took it. The Path calls it with its lock held, which is what orders the
// two paths' keystrokes; it must not block.
type InputQueue func(frame []byte) bool

// Offer starts a negotiation, and reports whether this attachment may have
// one: only the first offer, on the link, may.
func (p *Path) Offer() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mode != pathOnLink {
		return false
	}
	p.mode = pathNegotiating
	return true
}

// Negotiated keeps the peer an answer produced, and reports whether the path
// still wants it; one that ended meanwhile does not, and the caller closes it.
func (p *Path) Negotiated(peer PathChannel) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mode != pathNegotiating {
		return false
	}
	p.peer = peer
	return true
}

// Opened moves the output to ch, and returns the output offset.
func (p *Path) Opened(ch PathChannel) (uint64, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mode != pathNegotiating {
		return 0, false
	}
	p.mode, p.peer = pathOnChannel, ch
	return p.outBytes, true
}

// Closed records that the channel is gone. The attachment is on the link for
// good; carried says whether the channel had been carrying output, whose
// screen may now be missing bytes.
func (p *Path) Closed() (carried bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	carried = p.mode == pathOnChannel
	p.mode = pathFellBack
	p.peer = nil
	p.held, p.heldBytes = nil, 0
	return carried
}

// Output says where one PTY read goes: the channel, or nil for the link, in
// which case it is counted into the output offset. The count and the choice
// are taken together, so a counted byte is a byte that went to the link.
func (p *Path) Output(bytes []byte) PathChannel {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mode == pathOnChannel && p.peer != nil {
		return p.peer
	}
	p.outBytes += uint64(len(bytes))
	return nil
}

// LinkInput is a keystroke frame from the link: queued with the count it
// advances, then any channel input that count has caught up to, after it.
func (p *Path) LinkInput(frame []byte, queue InputQueue) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.inBytes += uint64(len(frame))
	if queue(frame) {
		p.releaseHeld(queue)
	}
}

// ChannelInput is a keystroke frame from the channel. It is queued only after
// every byte the browser sent on the relay before switching; until then it
// waits, up to limit bytes. It reports false when it would exceed that: a
// browser whose offset never comes is not worth waiting for.
func (p *Path) ChannelInput(frame []byte, limit int, queue InputQueue) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	switch {
	case p.mode == pathFellBack:
		return true
	case p.inputReached() && len(p.held) == 0:
		queue(frame)
		return true
	case p.heldBytes+len(frame) > limit:
		return false
	}
	p.held = append(p.held, frame)
	p.heldBytes += len(frame)
	return true
}

// InputMoved records where the browser's input moved to the channel, and
// queues whatever was held for it once the link has caught up.
func (p *Path) InputMoved(offset uint64, queue InputQueue) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.mode == pathFellBack {
		return
	}
	p.inputOffset, p.inputKnown = offset, true
	p.releaseHeld(queue)
}

// Close abandons the channel, open or still negotiating, with the attachment.
func (p *Path) Close() {
	p.mu.Lock()
	peer := p.peer
	p.peer = nil
	p.mu.Unlock()
	if peer != nil {
		peer.Close()
	}
}

func (p *Path) inputReached() bool {
	return p.inputKnown && p.inBytes >= p.inputOffset
}

// releaseHeld queues the held channel input once the link has delivered
// everything before the browser's switch. Called with mu held.
func (p *Path) releaseHeld(queue InputQueue) {
	if !p.inputReached() || len(p.held) == 0 {
		return
	}
	held := p.held
	p.held, p.heldBytes = nil, 0
	for _, frame := range held {
		if !queue(frame) {
			return
		}
	}
}
