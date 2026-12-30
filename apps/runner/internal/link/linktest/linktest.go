// Package linktest is the link as a context's link adapter sees it, for that
// adapter's tests: a Port that records what it is sent and runs every lane's
// job at once, over a real Streams table.
package linktest

import (
	"bytes"
	"context"
	"sync"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Port records the messages and frames a handler sends. Its link is up, as
// epoch 1, from the start.
type Port struct {
	mu      sync.Mutex
	sent    []any
	frames  []byte
	streams link.Streams
}

var _ link.Port = (*Port)(nil)

// NewPort is a recording port on a link that is up.
func NewPort() *Port {
	p := &Port{}
	p.streams.Connected(1)
	return p
}

func (p *Port) Send(message any) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.sent = append(p.sent, message)
	return nil
}

func (p *Port) SendFrame(_ context.Context, _ uint32, bytes []byte) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.frames = append(p.frames, bytes...)
	return nil
}

// Fail records command.failed with the error's code, as the runner sends it.
func (p *Port) Fail(commandID string, err error) {
	failed := link.CommandFailed{Type: "command.failed", CommandID: commandID, Detail: err.Error()}
	if pe := problem.From(err); pe != nil {
		failed.Code = pe.Code
	}
	_ = p.Send(failed)
}

// Run runs job at once, on the caller's goroutine.
func (p *Port) Run(_ string, _ link.Body, job func()) { job() }

// Go runs job on a goroutine of its own, as the runner does.
func (p *Port) Go(_ link.Body, job func()) { go job() }

func (p *Port) Life() context.Context { return context.Background() }

func (p *Port) Streams() *link.Streams { return &p.streams }

// Sent is every message sent so far, in order.
func (p *Port) Sent() []any {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]any(nil), p.sent...)
}

// Framed is every frame's bytes sent so far, joined.
func (p *Port) Framed() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return string(p.frames)
}

// Log is a log a handler's goroutines write to while a test reads it.
type Log struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (l *Log) Write(b []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.Write(b)
}

func (l *Log) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.String()
}

// Deliver hands msg to route the way the link does, and fails t when route
// does not take it.
func Deliver(t *testing.T, route link.Route, msg link.Message) {
	t.Helper()
	var router link.Router
	router.Add(route.Takes()...)
	if err := router.Dispatch(msg); err != nil {
		t.Fatalf("%s: %v", msg.Type, err)
	}
}
