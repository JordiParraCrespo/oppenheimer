package fake

import (
	"context"
	"fmt"
	"io"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// PTY is an attachment's PTY a test drives: reads wait for it to close, or
// answer what Output hands them, a wedged one's writes never return until it
// does, and what it is written, resized to and asked to redraw is recorded.
type PTY struct {
	wedged bool
	// Stuck, when set, holds every write until it is closed, whatever the PTY
	// does: closing a real one does not end a write under way on it.
	Stuck chan struct{}
	// Output, when set, is what the PTY prints, one read per value.
	Output chan []byte

	mu      sync.Mutex
	sizes   []app.Size
	redraws int
	written []byte
	closed  chan struct{}
	closing sync.Once
}

var _ app.Attachment = (*PTY)(nil)

// NewPTY is an open PTY; a wedged one takes no input.
func NewPTY(wedged bool) *PTY { return &PTY{wedged: wedged, closed: make(chan struct{})} }

func (p *PTY) Read(buf []byte) (int, error) {
	select {
	case out := <-p.Output:
		return copy(buf, out), nil
	case <-p.closed:
		return 0, io.EOF
	}
}

// Flood has the PTY print chunk after chunk of bytes, as fast as it is read,
// until it closes.
func (p *PTY) Flood(chunk int) {
	p.Output = make(chan []byte)
	go func() {
		bytes := make([]byte, chunk)
		for {
			select {
			case p.Output <- bytes:
			case <-p.closed:
				return
			}
		}
	}()
}

func (p *PTY) Write(b []byte) (int, error) {
	if p.Stuck != nil {
		<-p.Stuck
		return 0, io.ErrClosedPipe
	}
	if p.wedged {
		<-p.closed
		return 0, io.ErrClosedPipe
	}
	p.mu.Lock()
	p.written = append(p.written, b...)
	p.mu.Unlock()
	return len(b), nil
}

// Written is every byte written to the PTY so far.
func (p *PTY) Written() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return string(p.written)
}

func (p *PTY) Resize(size app.Size) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.sizes = append(p.sizes, size)
	return nil
}

// Resizes is every size the PTY was given, in order.
func (p *PTY) Resizes() []app.Size {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]app.Size(nil), p.sizes...)
}

func (p *PTY) Redraw() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.redraws++
	return nil
}

// Redrawn is how many times the PTY was asked to redraw.
func (p *PTY) Redrawn() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.redraws
}

func (p *PTY) Close() error {
	p.closing.Do(func() { close(p.closed) })
	return nil
}

// IsClosed reports whether the PTY was closed.
func (p *PTY) IsClosed() bool {
	select {
	case <-p.closed:
		return true
	default:
		return false
	}
}

// PTYTerminals is Terminals whose attach hands out one PTY, after Gate lets
// it through when Gate is set, and says so on Entered.
type PTYTerminals struct {
	*Terminals
	PTY     *PTY
	Gate    chan struct{}
	Entered chan struct{}
	// ReadOnly and Size are what the last attach asked for, read once
	// Entered said so.
	ReadOnly bool
	Size     app.Size
	// Scrollback and ScrollError are what a scrollback read answers, and
	// Scrolled, when set, is told the target, line count and colours it was
	// asked for.
	Scrollback  string
	ScrollError error
	Scrolled    chan string
}

// NewPTYTerminals is an in-memory tmux whose attaches open onto pty.
func NewPTYTerminals(pty *PTY, gate chan struct{}) *PTYTerminals {
	return &PTYTerminals{Terminals: NewTerminals(), PTY: pty, Gate: gate, Entered: make(chan struct{}, 4)}
}

func (t *PTYTerminals) CaptureHistory(_ context.Context, target string, lines int, colours bool) (string, error) {
	if t.Scrolled != nil {
		t.Scrolled <- fmt.Sprintf("%s %d %v", target, lines, colours)
	}
	return t.Scrollback, t.ScrollError
}

func (t *PTYTerminals) Attach(_ context.Context, _ string, size app.Size, readOnly bool) (app.Attachment, error) {
	t.ReadOnly, t.Size = readOnly, size
	t.Entered <- struct{}{}
	if t.Gate != nil {
		<-t.Gate
	}
	return t.PTY, nil
}
