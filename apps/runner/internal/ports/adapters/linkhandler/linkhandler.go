// Package linkhandler is a session's listening ports on the link:
// `port.list` names them, `port.open` carries one connection to one of them
// as a tunnel the console's preview reads through, and `port.close` is the
// relay hanging it up.
package linkhandler

import (
	"context"
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/domain"
)

// lanePortList prefixes one lane per session: reading every process's
// sockets takes a moment, so it runs off the read loop.
const lanePortList = "port:list:"

// listingMax is PORT_LISTING_MAX_ENTRIES in the shared protocol.
const listingMax = 64

// Handler routes the port commands to the ports service. A nil service is a
// platform the runner cannot read ports on: its hello does not name the
// capability, and a command sent anyway is refused.
type Handler struct {
	ports  *app.Service
	port   link.Port
	logger *slog.Logger
}

var _ link.Route = (*Handler)(nil)

func New(ports *app.Service, port link.Port, logger *slog.Logger) *Handler {
	return &Handler{ports: ports, port: port, logger: logger}
}

func (h *Handler) Types() []string {
	return []string{link.TypePortList, link.TypePortOpen, link.TypePortClose}
}

func (h *Handler) Capabilities() []string {
	if h.ports == nil {
		return nil
	}
	return []string{link.CapabilityPortForward}
}

func (h *Handler) LinkUp() {}

func (h *Handler) Handle(msg link.Message) {
	switch msg.Type {
	case link.TypePortList:
		var m link.PortList
		if msg.Decode(&m) == nil {
			h.port.Run(lanePortList+m.SessionID, func() { h.list(h.port.Life(), m) })
		}
	case link.TypePortOpen:
		var m link.PortOpen
		if msg.Decode(&m) == nil {
			// One per connection a page makes, so never queued behind another.
			// Known as dialling from here, so a port.close that overtakes the
			// dial is not lost.
			streams := h.port.Streams()
			epoch := streams.Epoch()
			streams.Dialing(m.AttachmentID)
			go func() {
				if streams.Live(epoch) {
					h.open(m, epoch)
				}
			}()
		}
	case link.TypePortClose:
		var m link.PortClose
		if msg.Decode(&m) == nil {
			link.HangUpTunnel(h.port.Streams(), m.AttachmentID)
		}
	}
}

// list answers the session's listening ports.
func (h *Handler) list(ctx context.Context, m link.PortList) {
	if h.ports == nil {
		h.port.Fail(m.CommandID, domain.ErrUnsupported)
		return
	}
	listeners, err := h.ports.List(ctx, m.SessionID)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	ports := make([]link.ListedPort, 0, len(listeners))
	for _, l := range listeners {
		if len(ports) == listingMax {
			break
		}
		ports = append(ports, link.ListedPort{Port: l.Port, Process: cut(l.Process, 100)})
	}
	_ = h.port.Send(link.PortListing{Type: link.TypePortListing, CommandID: m.CommandID, Ports: ports})
}

// open dials one of the session's ports for the relay, and pumps it.
func (h *Handler) open(m link.PortOpen, epoch uint64) {
	streams := h.port.Streams()
	if h.ports == nil {
		streams.DialFailed(m.AttachmentID)
		h.port.Fail(m.CommandID, domain.ErrUnsupported)
		return
	}
	conn, _, err := h.ports.Open(h.port.Life(), m.SessionID, m.Port)
	if err != nil {
		streams.DialFailed(m.AttachmentID)
		h.port.Fail(m.CommandID, err)
		return
	}
	t, ctx := link.NewTunnel(h.port.Life(), m.AttachmentID, m.SessionID, conn, h.port, h.logger)
	if !streams.Dialed(t.ID(), epoch, t) {
		t.Close()
		return
	}
	_ = h.port.Send(link.PortOpened{Type: link.TypePortOpened, AttachmentID: t.ID()})
	t.Start(ctx)
}

// cut keeps the first n bytes of s.
func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
