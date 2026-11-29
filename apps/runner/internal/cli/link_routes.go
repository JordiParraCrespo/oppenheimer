package cli

import (
	"context"
	"log/slog"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram"
	tglink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp"
	walink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/adapters/linkhandler"
)

// linkPort is the handler as a context's link adapter holds it.
type linkPort struct{ h *linkHandler }

var _ link.Port = linkPort{}

func (p linkPort) Send(message any) error           { return p.h.client.Send(message) }
func (p linkPort) Fail(commandID string, err error) { p.h.fail(commandID, err) }
func (p linkPort) Run(lane string, job func())      { p.h.lanes.run(lane, job) }
func (p linkPort) Life() context.Context            { return p.h.life }

// route hands the messages a context takes to it, in the order registered.
func (h *linkHandler) route(r link.Route) {
	if h.routeByType == nil {
		h.routeByType = map[string]link.Route{}
	}
	for _, t := range r.Types() {
		h.routeByType[t] = r
	}
	h.routes = append(h.routes, r)
}

// startWhatsApp builds the device (unless the host offers none) and opens it
// on the daemon's context, reporting through the link.
func (h *linkHandler) startWhatsApp(logger *slog.Logger) {
	if h.app.WhatsApp == nil && WhatsAppEnabled() {
		h.app.WhatsApp = whatsapp.New(h.app.Paths.WhatsApp(), logger)
	}
	r := walink.New(h.app.WhatsApp, linkPort{h})
	h.route(r)
	r.Start(logger)
}

// startTelegram builds the bot (unless the host offers none) and starts it on
// the daemon's context, reporting through the link.
func (h *linkHandler) startTelegram(logger *slog.Logger) {
	if h.app.Telegram == nil && TelegramEnabled() {
		h.app.Telegram = telegram.New(h.app.Paths.Telegram(), logger)
	}
	r := tglink.New(h.app.Telegram, linkPort{h})
	h.route(r)
	r.Start(logger)
}
