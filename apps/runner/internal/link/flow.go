package link

import (
	"context"
	"sync"
)

// FlowWindow is one attachment's credit, against CreditWindow (256 KB,
// from the protocol's constants): bytes sent minus bytes the browser
// acknowledged consuming. A pump acquires before every read and blocks while
// the window is spent; a credit or a close wakes it.
type FlowWindow struct {
	mu       sync.Mutex
	cond     *sync.Cond
	inFlight int
	closed   bool
}

// NewFlowWindow is an empty window.
func NewFlowWindow() *FlowWindow {
	w := &FlowWindow{}
	w.cond = sync.NewCond(&w.mu)
	return w
}

// Acquire blocks until at least one byte of window is free, or the
// attachment closes or ctx ends. It answers false when there is nothing
// left to read for.
func (w *FlowWindow) Acquire(ctx context.Context) bool {
	stop := context.AfterFunc(ctx, func() {
		w.mu.Lock()
		w.cond.Broadcast()
		w.mu.Unlock()
	})
	defer stop()
	w.mu.Lock()
	defer w.mu.Unlock()
	for w.inFlight >= CreditWindow && !w.closed && ctx.Err() == nil {
		w.cond.Wait()
	}
	return !w.closed && ctx.Err() == nil
}

// Sent records bytes queued for the browser.
func (w *FlowWindow) Sent(n int) {
	w.mu.Lock()
	w.inFlight += n
	w.mu.Unlock()
}

// Credit records bytes the browser consumed.
func (w *FlowWindow) Credit(n int) {
	w.mu.Lock()
	w.inFlight -= n
	if w.inFlight < 0 {
		w.inFlight = 0
	}
	w.cond.Broadcast()
	w.mu.Unlock()
}

// Reset forgets every byte in flight. For bytes that will never be credited:
// those the direct path was carrying when it closed. A late credit for one
// that did arrive is clamped at zero by Credit.
func (w *FlowWindow) Reset() {
	w.mu.Lock()
	w.inFlight = 0
	w.cond.Broadcast()
	w.mu.Unlock()
}

func (w *FlowWindow) Close() {
	w.mu.Lock()
	w.closed = true
	w.cond.Broadcast()
	w.mu.Unlock()
}
