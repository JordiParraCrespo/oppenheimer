// Package linkhandler is the host's Telegram bot on the link:
// `telegram.link`, `telegram.unlink`, `telegram.send` and `telegram.ack`
// from the control plane, `telegram.state` and `telegram.messages` to it. The
// bot lives on the daemon's context, not a link's: a link that drops leaves
// it polling, and what arrives meanwhile waits in its outbox. The token a
// `telegram.link` carries is handed to the service and never logged.
package linkhandler

import (
	"context"
	"fmt"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/telegram/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// Telegram's lanes: connecting and disconnecting run one after another on
// one, sends in the order they came on another, so a send paced behind a
// group's limit holds up no connect.
const (
	laneLink = "telegram:link"
	laneSend = "telegram:send"
	laneAck  = "telegram:ack"
)

// callTimeout bounds a connect or a send: Telegram answers in seconds, and a
// send may wait its pacing (domain.MaxWait) first.
const callTimeout = 30 * time.Second

// Handler routes the link's Telegram messages to the bot. A nil service is a
// host that offers none: its hello does not name the capability, and a
// command sent to it anyway is refused.
type Handler struct {
	bot  *app.Service
	port link.Port
}

var _ link.Route = (*Handler)(nil)

// New builds the handler and, when the host offers a bot, makes the link
// what it reports to.
func New(bot *app.Service, port link.Port) *Handler {
	h := &Handler{bot: bot, port: port}
	if bot != nil {
		bot.SetPublisher(publisher{port: port})
	}
	return h
}

// Start reads the bot's store, before the link is up: a `telegram.link` that
// came first would be refused.
func (h *Handler) Start(ctx context.Context) error {
	if h.bot == nil {
		return nil
	}
	if err := h.bot.Start(ctx); err != nil {
		return fmt.Errorf("the bot's store could not be read; Telegram is off on this host: %w", err)
	}
	return nil
}

// Run keeps the bot polling until ctx ends. A host that offers none has
// nothing to run.
func (h *Handler) Run(ctx context.Context) error {
	if h.bot == nil {
		return nil
	}
	return h.bot.Run(ctx)
}

func (h *Handler) Types() []string {
	return []string{link.TypeTelegramLink, link.TypeTelegramUnlink, link.TypeTelegramSend, link.TypeTelegramAck}
}

func (h *Handler) Capabilities() []string {
	if h.bot == nil {
		return nil
	}
	return []string{link.CapabilityTelegram}
}

// LinkUp tells a new link how the bot stands and hands it what waits.
func (h *Handler) LinkUp() {
	if h.bot == nil {
		return
	}
	go h.bot.LinkUp(h.port.Life())
}

func (h *Handler) Handle(msg link.Message) {
	switch msg.Type {
	case link.TypeTelegramLink:
		var m link.TelegramLink
		if msg.Decode(&m) == nil {
			h.port.Run(laneLink, func() {
				if h.bot == nil {
					h.port.Fail(m.CommandID, domain.ErrNotConnected.WithDetail("this host offers no Telegram bot"))
					return
				}
				ctx, cancel := context.WithTimeout(h.port.Life(), callTimeout)
				defer cancel()
				if err := h.bot.Link(ctx, m.Token); err != nil {
					h.port.Fail(m.CommandID, err)
				}
			})
		}
	case link.TypeTelegramUnlink:
		var m link.TelegramUnlink
		if msg.Decode(&m) == nil {
			h.port.Run(laneLink, func() {
				if h.bot == nil {
					_ = h.port.Send(link.TelegramState{Type: link.TypeTelegramState, State: string(domain.StateUnlinked)})
					return
				}
				if err := h.bot.Unlink(h.port.Life()); err != nil {
					h.port.Fail(m.CommandID, err)
				}
			})
		}
	case link.TypeTelegramSend:
		var m link.TelegramSend
		if msg.Decode(&m) == nil {
			h.port.Run(laneSend, func() { h.send(m) })
		}
	case link.TypeTelegramAck:
		var m link.TelegramAck
		if msg.Decode(&m) == nil && h.bot != nil {
			h.port.Run(laneAck, func() { h.bot.Ack(h.port.Life(), m.Keys) })
		}
	}
}

func (h *Handler) send(m link.TelegramSend) {
	if h.bot == nil {
		h.port.Fail(m.CommandID, domain.ErrNotConnected.WithDetail("this host offers no Telegram bot"))
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), callTimeout)
	defer cancel()
	id, at, err := h.bot.Send(ctx, m.ChatID, m.Text, m.ReplyToID)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	_ = h.port.Send(link.TelegramSent{Type: link.TypeTelegramSent, CommandID: m.CommandID, ID: id, SentAt: at})
}

// publisher is the link, as the Telegram service reports to it.
type publisher struct{ port link.Port }

var _ app.Publisher = publisher{}

func (p publisher) State(status domain.Status) {
	// A state lost to a link that is down is replaced by the one LinkUp sends.
	_ = p.port.Send(link.TelegramState{
		Type: link.TypeTelegramState, State: string(status.State),
		BotID: status.Bot.ID, Username: wiretext.Fit(status.Bot.Username, 64),
		Name: wiretext.Fit(status.Bot.Name, 200), Reason: wiretext.Fit(status.Reason, 200),
	})
}

func (p publisher) Messages(batch []domain.Inbound) bool {
	out := link.TelegramMessages{Type: link.TypeTelegramMessages, Messages: make([]link.TelegramMessagesMessages, 0, len(batch))}
	for _, m := range batch {
		out.Messages = append(out.Messages, link.TelegramMessagesMessages{
			Key: m.Key, ID: m.ID, ChatID: m.ChatID, ChatKind: string(m.ChatKind), ChatName: m.ChatName,
			SenderID: m.SenderID, SenderName: m.SenderName, SenderUsername: m.SenderUsername,
			Text: m.Text, Media: m.Media, ReplyToID: m.ReplyToID, SentAt: m.SentAt,
		})
	}
	return p.port.Send(out) == nil
}
