// Package linkhandler is the host's WhatsApp linked device on the link:
// `whatsapp.link`, `whatsapp.unlink`, `whatsapp.send`, `whatsapp.send.voice`,
// `whatsapp.react`, `whatsapp.ack` and `whatsapp.media.get` from the control
// plane, `whatsapp.state`, `whatsapp.chats`, `whatsapp.messages` and
// `whatsapp.media` to it. The device lives on the daemon's context, not a
// link's: a link that drops leaves it connected, and what arrives meanwhile
// waits in its outbox.
package linkhandler

import (
	"context"
	"encoding/base64"
	"log/slog"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// WhatsApp's lanes: pairing waits minutes for a scan, so it has one of its
// own, and sends run one after another on another, in the order they came.
const (
	lanePair = "whatsapp:pair"
	laneSend = "whatsapp:send"
	laneAck  = "whatsapp:ack"
	// Voice notes and images download on a lane of their own, so a slow one
	// never holds a send back.
	laneMedia = "whatsapp:media"
)

// mediaTimeout bounds one download of a voice note or an image; the control
// plane gives up on it a little later.
const mediaTimeout = 40 * time.Second

// sendTimeout bounds one send: WhatsApp answers in seconds, and a control
// plane waiting on the reply has given up long before a minute.
const sendTimeout = 30 * time.Second

// voiceSendTimeout bounds one voice note: an upload to WhatsApp's media
// servers, then the send. The control plane gives up a little later.
const voiceSendTimeout = 40 * time.Second

// Handler routes the link's WhatsApp messages to the device. A nil service
// is a host that offers none: its hello does not name the capabilities, and
// a command sent to it anyway is refused.
type Handler struct {
	device *app.Service
	port   link.Port
}

var _ link.Route = (*Handler)(nil)

// New builds the handler and, when the host offers a device, makes the link
// what it reports to.
func New(device *app.Service, port link.Port) *Handler {
	h := &Handler{device: device, port: port}
	if device != nil {
		device.SetPublisher(publisher{port: port})
	}
	return h
}

// Start opens the device on the daemon's context, off the caller's
// goroutine.
func (h *Handler) Start(logger *slog.Logger) {
	if h.device == nil {
		return
	}
	go func() {
		if err := h.device.Start(h.port.Life()); err != nil {
			logger.Error("whatsapp: the device store could not be opened; WhatsApp is off on this host", slog.Any("error", err))
		}
	}()
}

func (h *Handler) Types() []string {
	return []string{
		link.TypeWhatsappLink, link.TypeWhatsappUnlink, link.TypeWhatsappSend, link.TypeWhatsappAck,
		link.TypeWhatsappMediaGet, link.TypeWhatsappSendVoice, link.TypeWhatsappReact,
	}
}

func (h *Handler) Capabilities() []string {
	if h.device == nil {
		return nil
	}
	return []string{
		link.CapabilityWhatsapp, link.CapabilityWhatsappVoice, link.CapabilityWhatsappVoiceSend,
		link.CapabilityWhatsappImage, link.CapabilityWhatsappReact,
	}
}

// LinkUp tells a new link how the device stands and hands it what waits,
// off the read loop.
func (h *Handler) LinkUp() {
	if h.device == nil {
		return
	}
	go h.device.LinkUp(h.port.Life())
}

func (h *Handler) Handle(msg link.Message) {
	switch msg.Type {
	case link.TypeWhatsappLink:
		var m link.WhatsappLink
		if msg.Decode(&m) == nil {
			h.port.Run(lanePair, func() {
				if h.device == nil {
					h.port.Fail(m.CommandID, domain.ErrNotConnected.WithDetail("this host offers no WhatsApp device"))
					return
				}
				if err := h.device.Link(h.port.Life()); err != nil {
					h.port.Fail(m.CommandID, err)
				}
			})
		}
	case link.TypeWhatsappUnlink:
		var m link.WhatsappUnlink
		if msg.Decode(&m) == nil {
			h.port.Run(laneSend, func() {
				if h.device == nil {
					_ = h.port.Send(link.WhatsappState{Type: link.TypeWhatsappState, State: string(domain.StateUnlinked)})
					return
				}
				if err := h.device.Unlink(h.port.Life()); err != nil {
					h.port.Fail(m.CommandID, err)
				}
			})
		}
	case link.TypeWhatsappSend:
		var m link.WhatsappSend
		if msg.Decode(&m) == nil {
			h.port.Run(laneSend, func() { h.send(m) })
		}
	case link.TypeWhatsappSendVoice:
		var m link.WhatsappSendVoice
		if msg.Decode(&m) == nil {
			h.port.Run(laneSend, func() { h.sendVoice(m) })
		}
	case link.TypeWhatsappReact:
		var m link.WhatsappReact
		if msg.Decode(&m) == nil {
			h.port.Run(laneSend, func() { h.react(m) })
		}
	case link.TypeWhatsappAck:
		var m link.WhatsappAck
		if msg.Decode(&m) == nil && h.device != nil {
			h.port.Run(laneAck, func() { h.device.Ack(h.port.Life(), m.Keys) })
		}
	case link.TypeWhatsappMediaGet:
		var m link.WhatsappMediaGet
		if msg.Decode(&m) == nil {
			h.port.Run(laneMedia, func() { h.media(m) })
		}
	}
}

// refuseOffline answers a command for a host that offers no device.
func (h *Handler) refuseOffline(commandID string) bool {
	if h.device != nil {
		return false
	}
	h.port.Fail(commandID, domain.ErrNotConnected.WithDetail("this host offers no WhatsApp device"))
	return true
}

func (h *Handler) media(m link.WhatsappMediaGet) {
	if h.refuseOffline(m.CommandID) {
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), mediaTimeout)
	defer cancel()
	// A control plane from before images sends no kind: a voice note.
	kind := domain.KeptVoice
	if m.Kind == string(domain.KeptImage) {
		kind = domain.KeptImage
	}
	data, mimetype, err := h.device.Media(ctx, kind, m.ChatID, m.MessageID)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	if mimetype == "" {
		mimetype = kind.DefaultMimetype()
	}
	_ = h.port.Send(link.WhatsappMedia{
		Type: link.TypeWhatsappMedia, CommandID: m.CommandID,
		Mimetype: wiretext.Fit(mimetype, 128), Data: base64.StdEncoding.EncodeToString(data),
	})
}

func (h *Handler) send(m link.WhatsappSend) {
	if h.refuseOffline(m.CommandID) {
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), sendTimeout)
	defer cancel()
	// An older control plane sends no replyTo, and the message goes unquoted.
	var quote *domain.Quote
	if m.ReplyTo != nil {
		quote = &domain.Quote{ID: m.ReplyTo.ID, SenderID: m.ReplyTo.SenderID}
	}
	id, at, err := h.device.Send(ctx, m.ChatID, m.Text, quote)
	h.sent(m.CommandID, id, at, err)
}

func (h *Handler) sendVoice(m link.WhatsappSendVoice) {
	if h.refuseOffline(m.CommandID) {
		return
	}
	audio, err := base64.StdEncoding.DecodeString(m.Data)
	if err != nil {
		h.port.Fail(m.CommandID, domain.ErrNotVoiceNote.WithDetail("the audio is not base64"))
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), voiceSendTimeout)
	defer cancel()
	id, at, err := h.device.SendVoice(ctx, m.ChatID, audio, m.Seconds)
	h.sent(m.CommandID, id, at, err)
}

func (h *Handler) react(m link.WhatsappReact) {
	if h.refuseOffline(m.CommandID) {
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), sendTimeout)
	defer cancel()
	id, at, err := h.device.React(ctx, m.ChatID, m.MessageID, m.SenderID, m.Emoji)
	h.sent(m.CommandID, id, at, err)
}

func (h *Handler) sent(commandID, id string, at time.Time, err error) {
	if err != nil {
		h.port.Fail(commandID, err)
		return
	}
	_ = h.port.Send(link.WhatsappSent{Type: link.TypeWhatsappSent, CommandID: commandID, ID: id, SentAt: at})
}

// publisher is the link, as the WhatsApp service reports to it.
type publisher struct{ port link.Port }

var _ app.Publisher = publisher{}

func (p publisher) State(status domain.Status) {
	out := link.WhatsappState{
		Type: link.TypeWhatsappState, State: string(status.State),
		Qr: status.QR, Phone: status.Phone, Name: wiretext.Fit(status.Name, 200), Reason: wiretext.Fit(status.Reason, 200),
	}
	if !status.QRExpiresAt.IsZero() {
		expires := status.QRExpiresAt.UTC()
		out.QrExpiresAt = &expires
	}
	// A state lost to a link that is down is replaced by the one LinkUp sends.
	_ = p.port.Send(out)
}

func (p publisher) Chats(batch []domain.KnownChat) {
	out := link.WhatsappChats{Type: link.TypeWhatsappChats, Chats: make([]link.WhatsappKnownChat, 0, len(batch))}
	for _, c := range batch {
		out.Chats = append(out.Chats, link.WhatsappKnownChat{
			ChatID: c.ChatID, ChatKind: string(c.Kind), ChatName: wiretext.Fit(c.Name, 200),
		})
	}
	// A list lost to a link that is down goes again with the next LinkUp.
	_ = p.port.Send(out)
}

func (p publisher) Identities(changes []domain.IdentityChange) {
	out := link.WhatsappIdentities{
		Type: link.TypeWhatsappIdentities, Changes: make([]link.WhatsappIdentitiesChanges, 0, len(changes)),
	}
	for _, c := range changes {
		out.Changes = append(out.Changes, link.WhatsappIdentitiesChanges{Phone: c.Phone, At: c.At.UTC()})
	}
	// A list lost to a link that is down goes again with the next LinkUp.
	_ = p.port.Send(out)
}

func (p publisher) Messages(batch []domain.Inbound) bool {
	out := link.WhatsappMessages{Type: link.TypeWhatsappMessages, Messages: make([]link.WhatsappInbound, 0, len(batch))}
	for _, m := range batch {
		out.Messages = append(out.Messages, link.WhatsappInbound{
			Key: m.Key, ID: m.ID, ChatID: m.ChatID, ChatKind: string(m.ChatKind),
			ChatName: wiretext.Fit(m.ChatName, 200), SenderID: m.SenderID, SenderName: wiretext.Fit(m.SenderName, 200),
			FromMe: m.FromMe, Text: m.Text, Media: m.Media, QuotedID: m.QuotedID,
			QuotedSenderID: m.QuotedSenderID, Mentions: m.Mentions,
			VoiceSeconds: m.VoiceSeconds, SentAt: m.SentAt,
		})
	}
	return p.port.Send(out) == nil
}
