package cli

import (
	"context"
	"log/slog"

	desktoplink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/desktop/adapters/linkhandler"
	deviceslink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/adapters/linkhandler"
	devdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	hostlink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	portslink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/ports/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
	sessionslink "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/linkhandler"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/terminal"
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
func (p linkPort) Streams() *link.Streams           { return &p.h.streams }
func (p linkPort) SendFrame(ctx context.Context, attachmentID uint32, bytes []byte) error {
	return p.h.client.SendFrame(ctx, attachmentID, bytes)
}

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

// startTerminal routes the sessions' terminals: the attachments the relay
// opens, their input and output, and the direct path beside the link, which
// answerer, when not nil, offers.
func (h *linkHandler) startTerminal(answerer *direct.Answerer) {
	h.route(terminal.New(terminal.Options{
		Sessions: h.app.Sessions, Conversations: h.app.Conversations, Answerer: answerer,
		Interacted: h.interacted, Logger: h.logger,
	}, linkPort{h}))
}

// interacted reports a person typing into a session's terminal as
// `session.interacted`, which resets the control plane's idle clock.
func (h *linkHandler) interacted(sessionID string) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, "session.interacted", map[string]any{"source": "terminal"})
}

// startHost routes the host's own commands (programs, the screen, a
// browser, the switches, the folder picker) to the host service.
func (h *linkHandler) startHost() {
	h.route(hostlink.New(h.app.Host, linkPort{h}, linkPreferences{h}).WithTools(h.app.BotTools))
}

// startSessionReads routes the session commands that read or ask and answer
// once (a conversation's page, a checkout's changes, a cloud reply, a bot's
// drive of a terminal, which the host's exec policy allows or refuses).
func (h *linkHandler) startSessionReads() {
	var replier sessionslink.CloudReplier = cloud.Replier{}
	if h.app.CloudReplies != nil {
		replier = h.app.CloudReplies
	}
	h.route(sessionslink.New(sessionslink.Options{
		Sessions: h.app.Sessions, Conversations: h.app.Conversations, Replier: replier,
		Drivable: func() error { return h.app.Host.TerminalDrivable() },
	}, linkPort{h}))
}

// startDevices routes the session's device: its screen, its input and the
// picks that move the session onto another device.
func (h *linkHandler) startDevices() {
	h.route(deviceslink.New(h.devices, linkPort{h}, h.logger, func(sessionID string, device devdomain.Device) {
		if h.app == nil || h.app.Sessions == nil {
			return
		}
		session, err := h.app.Sessions.Get(sessionID)
		if err != nil {
			return
		}
		writeSessionNote(session, h.app.Ports != nil, &device)
	}))
}

// startPorts routes the session's listening ports: their listing and the
// tunnels the console's preview reads through.
func (h *linkHandler) startPorts() {
	h.route(portslink.New(h.ports, linkPort{h}, h.logger))
}

// startDesktop routes the host's own screen, when the runner offers it.
func (h *linkHandler) startDesktop() {
	h.route(desktoplink.New(desktoplink.Options{
		Desktop: h.desktop, RecheckEvery: h.desktopRecheck, PointerEvery: h.desktopPointerEvery, Logger: h.logger,
	}, linkPort{h}))
}

// startWhatsApp builds the device (unless the host offers none) and opens it
// on the daemon's context, reporting through the link.
func (h *linkHandler) startWhatsApp(logger *slog.Logger) {
	if h.app.WhatsApp == nil && WhatsAppEnabled(h.app.setting(EnvWhatsApp)) {
		h.app.WhatsApp = whatsapp.New(h.app.Paths.WhatsApp(), logger)
	}
	r := walink.New(h.app.WhatsApp, linkPort{h})
	h.route(r)
	r.Start(logger)
}

// startTelegram builds the bot (unless the host offers none) and starts it on
// the daemon's context, reporting through the link.
func (h *linkHandler) startTelegram(logger *slog.Logger) {
	if h.app.Telegram == nil && TelegramEnabled(h.app.setting(EnvTelegram)) {
		h.app.Telegram = telegram.New(h.app.Paths.Telegram(), logger)
	}
	r := tglink.New(h.app.Telegram, linkPort{h})
	h.route(r)
	r.Start(logger)
}
