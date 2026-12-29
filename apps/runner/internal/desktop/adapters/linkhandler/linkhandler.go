// Package linkhandler is the host's own screen on the link: `desktop.open`
// dials the screen-sharing server on the host's loopback, signs in with the
// credentials the host's owner gave `runner desktop on`, and then carries
// RFB both ways as a port's tunnel does, with a Viewer on the browser's
// side: it answers the browser's handshake itself, asking for no password,
// and drops the browser's input while it only watches.
package linkhandler

import (
	"context"
	"log/slog"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// recheckEvery is how often an open desktop reads the host owner's choice
// again, so `runner desktop off` (another process) cuts off a desktop already
// streaming within it.
const recheckEvery = 2 * time.Second

// pointerEvery is how often a watched desktop reads the host's pointer:
// about thirty a second, sent only when it moved.
const pointerEvery = 33 * time.Millisecond

// Options is the desktop the handler opens, and how often it looks again.
type Options struct {
	// Desktop is the host's screen; nil is a runner built without it, whose
	// hello does not name the capability.
	Desktop *app.Service
	// RecheckEvery and PointerEvery override recheckEvery and pointerEvery
	// when set.
	RecheckEvery, PointerEvery time.Duration
	Logger                     *slog.Logger
}

// Handler routes the desktop commands to the host's screen.
type Handler struct {
	opts Options
	port link.Port
}

var _ link.Route = (*Handler)(nil)

func New(opts Options, port link.Port) *Handler {
	if opts.RecheckEvery == 0 {
		opts.RecheckEvery = recheckEvery
	}
	if opts.PointerEvery == 0 {
		opts.PointerEvery = pointerEvery
	}
	return &Handler{opts: opts, port: port}
}

func (h *Handler) Capabilities() []string {
	if h.opts.Desktop == nil {
		return nil
	}
	return []string{link.CapabilityDesktopStream}
}

func (h *Handler) LinkUp() {}

func (h *Handler) Takes() []link.Take {
	return []link.Take{
		link.On(func(m link.DesktopOpen) {
			// Signing in to the server is a round trip or two: off the read
			// loop, and known as dialling from here, as a port is.
			streams := h.port.Streams()
			epoch := streams.Epoch()
			streams.Dialing(m.AttachmentID)
			h.port.Go(m, func() {
				if streams.Live(epoch) {
					h.open(m, epoch)
				}
			})
		}),
		link.On(func(m link.DesktopControl) {
			h.control(m)
		}),
		link.On(func(m link.DesktopClose) {
			// A desktop is a tunnel with a viewer: it closes the same way.
			link.HangUpTunnel(h.port.Streams(), m.AttachmentID)
		}),
	}
}

// open signs in to the host's screen-sharing server for the relay, and
// pumps it.
func (h *Handler) open(m link.DesktopOpen, epoch uint64) {
	streams := h.port.Streams()
	if h.opts.Desktop == nil {
		streams.DialFailed(m.AttachmentID)
		h.port.Fail(m.CommandID, domain.ErrOff)
		return
	}
	conn, err := h.opts.Desktop.Open(h.port.Life())
	if err != nil {
		streams.DialFailed(m.AttachmentID)
		h.port.Fail(m.CommandID, err)
		return
	}
	t, ctx := link.NewTunnel(h.port.Life(), m.AttachmentID, "", conn, h.port, h.opts.Logger)
	v := &viewer{t: t, viewer: domain.NewViewer(m.Control), logger: h.opts.Logger}
	t.SetFilter(v)
	if !streams.Dialed(t.ID(), epoch, t) {
		t.Close()
		return
	}
	_ = h.port.Send(link.DesktopOpened{Type: link.TypeDesktopOpened, AttachmentID: t.ID()})
	// The browser reads the version first. The server says nothing more
	// until the browser's ClientInit reaches it, so this cannot interleave
	// with what the tunnel reads.
	if !t.Send(ctx, v.viewer.Greeting()) {
		return
	}
	t.Start(ctx)
	// A desktop nobody checks any more would stay open after sharing is off.
	crash.GoOr("watching that the desktop is still shared", func() { h.watch(ctx, t) }, func(error) { t.End("the host failed to check its desktop") })
	if h.opts.Desktop.TracksPointer() {
		crash.Go("following the pointer", func() { h.pointer(ctx, t, v.viewer) })
	}
}

// pointer tells a watching browser where the host's pointer is: the
// screen-sharing server does not (Apple's sends the pointer's shape, never
// its position). Nothing is sent while the browser is in control, since its
// own pointer is the host's then.
func (h *Handler) pointer(ctx context.Context, t *link.Tunnel, viewer *domain.Viewer) {
	ticker := time.NewTicker(h.opts.PointerEvery)
	defer ticker.Stop()
	var trail domain.PointerTrail
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			control := viewer.Control()
			var at domain.Pointer
			if !control {
				var ok bool
				if at, ok = h.opts.Desktop.Pointer(); !ok {
					continue
				}
			}
			if !trail.Next(at, control) {
				continue
			}
			_ = h.port.Send(link.DesktopPointer{
				Type: link.TypeDesktopPointer, AttachmentID: t.ID(),
				X: at.X, Y: at.Y, Width: at.Width, Height: at.Height,
			})
		}
	}
}

// watch ends a desktop once the host's owner stops sharing it. A settings
// file that cannot be read ends it too: sharing is what has to be shown,
// never assumed.
func (h *Handler) watch(ctx context.Context, t *link.Tunnel) {
	ticker := time.NewTicker(h.opts.RecheckEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if settings, err := h.opts.Desktop.Settings(); err != nil || !settings.Enabled {
				t.End("the host stopped sharing its desktop")
				return
			}
		}
	}
}

// control lets the browser click and type, or takes that away.
func (h *Handler) control(m link.DesktopControl) {
	if t, ok := h.port.Streams().Get(m.AttachmentID).(*link.Tunnel); ok {
		if v, ok := t.Filter().(*viewer); ok {
			v.viewer.SetControl(m.Control)
		}
	}
}

// viewer is a desktop tunnel's filter: the browser's half of RFB, which
// answers its handshake and drops its input while it only watches.
type viewer struct {
	t      *link.Tunnel
	viewer *domain.Viewer
	logger *slog.Logger
}

// Filter runs what the browser sent through the Viewer: the handshake's
// answers go back to the browser, the rest on to the server.
func (v *viewer) Filter(ctx context.Context, chunk []byte) ([]byte, bool) {
	answer, forward, err := v.viewer.Feed(chunk)
	if err != nil {
		v.logger.Warn("a browser broke RFB on the desktop; closing it",
			slog.Uint64("attachment", uint64(v.t.ID())), slog.Any("error", err))
		v.t.End("the browser broke RFB")
		return nil, false
	}
	if len(answer) > 0 && !v.t.Send(ctx, answer) {
		return nil, false
	}
	return forward, true
}
