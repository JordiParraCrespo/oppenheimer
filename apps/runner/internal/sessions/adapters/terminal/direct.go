package terminal

// The direct path's handler side: the link
// forwards a browser's offer, this file answers it and tells the attachment's
// path (direct.Path) what happened. Which bytes go where is the
// path's; this file only translates between the link, the channel and it.
//
// A channel that closes sends the attachment back to the link, and tmux
// repaints the client's whole screen, which is what repairs whatever the
// channel did not deliver. The attachment itself stays open, so the terminal
// never sees a reconnect; the browser treats output arriving on the relay
// again as the same fallback.

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// directHeld bounds the channel input that may wait for the link to catch up
// to the browser's offset. Keystrokes are small; a browser that sends this
// much before its own offset arrives is not one worth waiting for.
const directHeld = 64 << 10

// offerTimeout bounds answering one offer, ICE gathering included.
const offerTimeout = 10 * time.Second

// attachWait is how often an offer looks again for an attachment tmux is
// still opening. The relay tells the browser `attached` as it sends the
// attach, so a quick browser's offer can arrive while the PTY is being made.
const attachWait = 50 * time.Millisecond

// sendOutput hands one PTY read to whichever path the attachment is on. A
// channel that closes under the send is the path falling back, never the PTY
// ending: the read goes to the link instead, and the pump carries on there.
func (h *Handler) sendOutput(ctx context.Context, att *attachment, bytes []byte) error {
	if channel := att.path.Output(bytes); channel != nil {
		err := channel.Send(ctx, bytes)
		if err == nil || ctx.Err() != nil {
			return err
		}
		h.directClosed(att)
	}
	return h.port.SendFrame(ctx, att.id, bytes)
}

// awaitAttachment is the attachment id names, waiting for one this link is
// still opening; nil once ctx ends or the link that allocated the id is gone.
func (h *Handler) awaitAttachment(ctx context.Context, id uint32, epoch uint64) *attachment {
	ticker := time.NewTicker(attachWait)
	defer ticker.Stop()
	for {
		if att := h.attachmentByID(id); att != nil {
			return att
		}
		if !h.port.Streams().Live(epoch) {
			return nil
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

// directOffer answers a browser's offer for an attachment this host holds.
// It runs off the read loop: gathering candidates takes up to seconds.
func (h *Handler) directOffer(m link.AttachmentDirectOffer, epoch uint64) {
	refuse := func(reason string) {
		_ = h.port.Send(link.AttachmentDirectRefused{Type: link.TypeAttachmentDirectRefused, AttachmentID: m.AttachmentID, Reason: reason})
	}
	if h.opts.Answerer == nil {
		refuse("this host has no direct path")
		return
	}
	ctx, cancel := context.WithTimeout(h.port.Life(), offerTimeout)
	defer cancel()
	att := h.awaitAttachment(ctx, m.AttachmentID, epoch)
	if att == nil {
		refuse("no such attachment on this host")
		return
	}
	if !att.path.Offer() {
		refuse("this attachment already has a direct path")
		return
	}
	answer, peer, err := h.opts.Answerer.Answer(ctx, m.Sdp, m.IceServers, direct.Handlers{
		Open:    func(ch *direct.Channel) { h.directOpened(att, ch) },
		Message: func(bytes []byte) { h.directInput(att, bytes) },
		Closed:  func() { h.directClosed(att) },
	})
	if err != nil {
		reason := "the direct path could not be negotiated"
		if errors.Is(err, direct.ErrTooManyPeers) {
			reason = err.Error()
		}
		h.logger.Info("direct path refused", slog.String("attachment", att.String()), slog.Any("error", err))
		att.path.Closed()
		refuse(reason)
		return
	}
	if !att.path.Negotiated(peer) || h.attachmentByID(att.id) != att {
		// Detached while the answer was being gathered.
		peer.Close()
		return
	}
	_ = h.port.Send(link.AttachmentDirectAnswer{Type: link.TypeAttachmentDirectAnswer, AttachmentID: att.id, Sdp: answer})
}

// directOpened moves the attachment's output to ch and tells the browser
// after which byte.
func (h *Handler) directOpened(att *attachment, ch *direct.Channel) {
	offset, ok := att.path.Opened(ch)
	if !ok || h.attachmentByID(att.id) != att {
		ch.Close()
		return
	}
	h.logger.Info("attachment moved to a direct path", slog.String("attachment", att.String()), slog.Uint64("offset", offset))
	_ = h.port.Send(link.AttachmentPath{Type: link.TypeAttachmentPath, AttachmentID: att.id, Offset: offset})
}

// directClosed puts the attachment back on the link when its channel goes
// away. If the channel had been carrying output, some of it may not have
// arrived: the client is asked to repaint, and the bytes that were in flight,
// which will never be credited, are forgotten.
func (h *Handler) directClosed(att *attachment) {
	if !att.path.Closed() || h.attachmentByID(att.id) != att {
		return
	}
	h.logger.Info("direct path closed; attachment back on the link", slog.String("attachment", att.String()))
	att.flow.Reset()
	if err := att.pty.Redraw(); err != nil {
		h.logger.Warn("could not ask the terminal to repaint after the direct path closed",
			slog.String("attachment", att.String()), slog.Any("error", err))
	}
}

// directInput is a keystroke frame from the channel.
func (h *Handler) directInput(att *attachment, bytes []byte) {
	if att.readOnly {
		// A watcher's input is dropped here on this path too, as Frame drops
		// it on the link; tmux holds the client read-only as well.
		return
	}
	frame := append([]byte(nil), bytes...)
	if !att.path.ChannelInput(frame, directHeld, h.inputQueue(att)) && h.release(att) {
		crash.Go("closing a terminal", func() { h.closeAttachment(att, "direct input outran the relay") })
	}
}

// directInputOffset records where the browser's input moved to the channel.
func (h *Handler) directInputOffset(m link.AttachmentPath) {
	if att := h.attachmentByID(m.AttachmentID); att != nil {
		att.path.InputMoved(m.Offset, h.inputQueue(att))
	}
}

// inputQueue is queueInput for one attachment, as the path calls it.
func (h *Handler) inputQueue(att *attachment) direct.InputQueue {
	return func(frame []byte) bool { return h.queueInput(att, frame) }
}
