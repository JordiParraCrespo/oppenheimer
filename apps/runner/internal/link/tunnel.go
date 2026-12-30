package link

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// tunnelChunk is the most one frame of a tunnel's bytes carries, well under
// the link's frame cap so a tunnel never holds up the panes beside it.
const tunnelChunk = 64 * 1024

// tunnelInput is how many frames from the control plane may wait for the
// socket. The relay sends no more than a credit window, a few frames of
// tunnelChunk, so a full queue is a relay that broke the window.
const tunnelInput = 64

// Tunnel is one TCP connection carried over the link as an attachment (a
// session's port, the host's desktop): what the socket sends goes up as
// frames under the id, each direction under the link's credit window.
// Up, the window is the FlowWindow a terminal's PTY pump reads under; down,
// the relay keeps it, and this side credits each frame the socket took.
type Tunnel struct {
	id        uint32
	sessionID string
	conn      net.Conn
	cancel    context.CancelFunc
	port      Port
	logger    *slog.Logger
	// flow is the relay's credit for what this tunnel sent it.
	flow *FlowWindow
	// input is the relay's bytes waiting for the socket.
	input chan []byte
	// filter, when set, sees what the relay sent before the socket does and
	// says what the socket gets instead (a desktop's). Nil on a port, whose
	// bytes pass untouched.
	filter TunnelFilter
	once   sync.Once
}

// TunnelFilter rewrites the relay's bytes for a tunnel's socket: forward is
// what the socket takes, which may be nothing; false is a tunnel that ended.
type TunnelFilter interface {
	Filter(ctx context.Context, chunk []byte) (forward []byte, ok bool)
}

// NewTunnel carries conn under id, for as long as life lasts. The context it
// answers ends when the tunnel closes.
func NewTunnel(life context.Context, id uint32, sessionID string, conn net.Conn, port Port, logger *slog.Logger) (*Tunnel, context.Context) {
	ctx, cancel := context.WithCancel(life)
	return &Tunnel{
		id: id, sessionID: sessionID, conn: conn, cancel: cancel, port: port, logger: logger,
		flow: NewFlowWindow(), input: make(chan []byte, tunnelInput),
	}, ctx
}

// ID is the attachment id the tunnel is carried under.
func (t *Tunnel) ID() uint32 { return t.id }

// SetFilter puts f between the relay and the socket. Set before Start.
func (t *Tunnel) SetFilter(f TunnelFilter) { t.filter = f }

// Filter is the tunnel's filter, or nil.
func (t *Tunnel) Filter() TunnelFilter { return t.filter }

// Credit is the relay's acknowledgement of bytes it passed on.
func (t *Tunnel) Credit(bytes int) { t.flow.Credit(bytes) }

// Stop ends the tunnel; the relay already knows.
func (t *Tunnel) Stop() { t.Close() }

// Close ends the connection; the pumps see it and stop.
func (t *Tunnel) Close() {
	t.once.Do(func() {
		t.cancel()
		t.flow.Close()
		_ = t.conn.Close()
	})
}

// Start pumps the tunnel both ways.
func (t *Tunnel) Start(ctx context.Context) {
	failed := func(error) { t.End("the runner failed to carry it") }
	crash.GoOr("carrying a tunnel to the browser", func() { t.up(ctx) }, failed)
	crash.GoOr("carrying a tunnel to its port", func() { t.down(ctx) }, failed)
}

// Send sends the runner's own bytes to the browser (a few bytes of a
// handshake), counted against the window the relay credits.
func (t *Tunnel) Send(ctx context.Context, bytes []byte) bool {
	if err := t.port.SendFrame(ctx, t.id, bytes); err != nil {
		t.End("link refused a frame")
		return false
	}
	t.flow.Sent(len(bytes))
	return true
}

// up sends what the socket says to the relay, a chunk at a time, while the
// relay has credit for it.
func (t *Tunnel) up(ctx context.Context) {
	buf := make([]byte, tunnelChunk)
	for t.flow.Acquire(ctx) {
		n, err := t.conn.Read(buf)
		if n > 0 {
			if sendErr := t.port.SendFrame(ctx, t.id, buf[:n]); sendErr != nil {
				t.End("link refused a frame")
				return
			}
			t.flow.Sent(n)
		}
		if err != nil {
			reason := "port closed"
			if !errors.Is(err, io.EOF) && ctx.Err() == nil {
				reason = "port failed"
			}
			t.End(reason)
			return
		}
	}
}

// down writes the relay's bytes to the socket, crediting each frame once
// the socket took it.
func (t *Tunnel) down(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case chunk := <-t.input:
			out := chunk
			if t.filter != nil {
				var ok bool
				if out, ok = t.filter.Filter(ctx, chunk); !ok {
					return
				}
			}
			if len(out) > 0 {
				if _, err := t.conn.Write(out); err != nil {
					t.End("port closed")
					return
				}
			}
			_ = t.port.Send(AttachmentCredit{Type: "attachment.credit", AttachmentID: t.id, Bytes: len(chunk)})
		}
	}
}

// Frame queues the relay's bytes for the socket. It runs on the read loop,
// so it never blocks: a relay that outran its window loses the tunnel.
func (t *Tunnel) Frame(bytes []byte) {
	select {
	case t.input <- append([]byte(nil), bytes...):
	default:
		t.logger.Warn("port tunnel input over its window; closing it", slog.Uint64("attachment", uint64(t.id)))
		crash.Go("closing a tunnel", func() { t.End("input over window") })
	}
}

// End closes a tunnel its own side ended, and tells the relay.
func (t *Tunnel) End(reason string) {
	if _, ok := t.port.Streams().Take(t.id, IsTunnel); !ok {
		return
	}
	t.Close()
	_ = t.port.Send(AttachmentClosed{Type: "attachment.closed", AttachmentID: t.id, Reason: reason})
}

// IsTunnel reports whether st is a tunnel.
func IsTunnel(st Stream) bool { _, ok := st.(*Tunnel); return ok }

// HangUpTunnel is the relay hanging a tunnel up: an open one closes, and one
// still being dialled is closed when its dial returns.
func HangUpTunnel(streams *Streams, id uint32) {
	if st, ok := streams.HangUp(id, IsTunnel); ok {
		st.(*Tunnel).Close()
	}
}
