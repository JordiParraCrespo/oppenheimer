package cli

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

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
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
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
		Sessions: h.view(), Conversations: h.view().Conversations(h.app.Conversations), Answerer: answerer,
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
	if h.app.Homes != nil {
		// A reply goes as the link's account's own claude.ai sign-in.
		replier = cloud.Replier{Env: h.app.Homes.EnvList(h.account())}
	}
	if h.app.CloudReplies != nil {
		replier = h.app.CloudReplies
	}
	h.route(sessionslink.New(sessionslink.Options{
		Sessions: h.view(), Conversations: h.view().Conversations(h.app.Conversations), Replier: replier,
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
		session, err := h.view().Get(sessionID)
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

// startWhatsApp builds the device (unless the host offers none), routes its
// messages and returns the part that keeps it open.
//
// The device is the account's: each link has its own, in its account's
// channel folder (channelDir), so one account's WhatsApp never answers for
// another's bots. App.WhatsApp is a device a test hands in.
func (h *linkHandler) startWhatsApp(logger *slog.Logger) lifecycle.Part {
	device := h.app.WhatsApp
	if device == nil && WhatsAppEnabled(h.app.setting(EnvWhatsApp)) {
		device = whatsapp.New(h.channelDir(h.app.Paths.WhatsApp(), "whatsapp"), logger)
	}
	r := walink.New(device, linkPort{h})
	h.route(r)
	return lifecycle.Part{Name: "whatsapp", Run: r.Run}
}

// startTelegram builds the bot (unless the host offers none), routes its
// messages and returns the part that keeps it polling.
//
// The bot is the account's, as startWhatsApp's device is.
func (h *linkHandler) startTelegram(logger *slog.Logger) lifecycle.Part {
	bot := h.app.Telegram
	if bot == nil && TelegramEnabled(h.app.setting(EnvTelegram)) {
		bot = telegram.New(h.channelDir(h.app.Paths.Telegram(), "telegram"), logger)
	}
	r := tglink.New(bot, linkPort{h})
	h.route(r)
	return lifecycle.Part{Name: "telegram", Start: r.Start, Run: r.Run}
}

// channelOwnerFile names, inside the folder an older runner kept a channel
// in, the account that folder is now.
const channelOwnerFile = ".account"

// channelDir is where this link's account keeps one channel's state. The
// folder an older runner used (shared) stays with the account it served: the
// one its owner file names or, before any account wrote one, the account
// whose identity was moved from that older runner, as the registry recorded
// it. Every other account gets a folder of its own under its identity, so a
// channel never moves to another account, not even when that one is unpaired
// and another becomes first.
func (h *linkHandler) channelDir(shared, name string) string {
	account := h.account()
	own := filepath.Join(h.app.Paths.Home, "identities", account, name)
	owner, marked, ok := h.app.legacyChannelOwner(shared)
	if !ok || owner != account {
		return own
	}
	if !marked {
		if err := os.WriteFile(filepath.Join(shared, channelOwnerFile), []byte(account+"\n"), 0o600); err != nil {
			h.logger.Warn("could not record whose a channel's folder is", slog.String("dir", shared), slog.Any("error", err))
		}
	}
	return shared
}

// legacyChannelOwner is the account a channel folder an older runner kept
// belongs to: the one its owner file names, else, while the folder is
// there, the account the registry recorded as migrated from that runner.
// marked says the owner file names it. ok is false for a folder that is not
// there, or one no account can be said to own, which no account then takes.
func (a *App) legacyChannelOwner(shared string) (owner string, marked, ok bool) {
	recorded, err := os.ReadFile(filepath.Join(shared, channelOwnerFile)) //nolint:gosec // a folder of the runner's own home
	if err == nil {
		return strings.TrimSpace(string(recorded)), true, true
	}
	if _, err := os.Stat(shared); err != nil || a.Identities == nil {
		return "", false, false
	}
	migrated, err := a.Identities.Migrated()
	if err != nil || migrated == "" {
		return "", false, false
	}
	return migrated, false, true
}
