package whatsmeow

import (
	"context"
	"log/slog"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// onEvent handles what client reports. An event of a client another has
// replaced is dropped: it says nothing about the device there is now.
func (d *Device) onEvent(client *whatsmeow.Client, raw any) {
	d.mu.Lock()
	if d.client != client || d.events == nil {
		d.mu.Unlock()
		return
	}
	d.handling++
	listener := d.events
	d.mu.Unlock()
	defer d.handled()
	switch evt := raw.(type) {
	case *events.Message:
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		read := reader{names: clientNames{d: d, client: client}, lids: client.Store.LIDs, self: selfOf(client), logger: d.logger}
		listener.Received(read.received(ctx, evt))
		cancel()
	case *events.Connected:
		// Never online: presence is what makes a linked device look like a
		// person at a keyboard, and a bot that never sleeps is what gets
		// numbers flagged.
		crash.Go("saying that WhatsApp is not read here", func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = client.SendPresence(ctx, types.PresenceUnavailable)
		})
		phone, name := "", client.Store.PushName
		if client.Store.ID != nil {
			phone = client.Store.ID.ToNonAD().String()
		}
		listener.Connected(phone, name)
		d.readChatsSoon(client, listener)
		crash.Go("sending WhatsApp identities", func() { d.sendIdentities(listener) })
	case *events.GroupInfo:
		// Only a rename changes the list; joins, leaves and settings do not.
		if evt.Name != nil {
			d.readChatsSoon(client, listener)
		}
	case *events.JoinedGroup, *events.Contact, *events.AppStateSyncComplete:
		// A group joined, a contact saved or changed, the phone's contacts
		// synced: the list Settings shows changed.
		d.readChatsSoon(client, listener)
	case *events.IdentityChange:
		// A contact's number moved to another phone; the control plane
		// decides whether it was the owner's. Kept and sent here, not on a
		// goroutine, so the link carries it ahead of the messages WhatsApp
		// delivers after it: the owner's first message from the new phone
		// must reach the control plane after the move that holds it.
		d.identityChanged(client, listener, evt)
	case *events.Disconnected, *events.KeepAliveTimeout:
		listener.Disconnected()
	case *events.LoggedOut:
		// whatsmeow has already deleted the keys.
		listener.LoggedOut("logged out: " + evt.Reason.String())
	case *events.StreamReplaced:
		// Another process opened the same keys: whatsmeow stops; so does this.
		listener.LoggedOut("another process opened this device")
	case *events.TemporaryBan:
		listener.LoggedOut("WhatsApp banned the number for now: " + evt.String())
	case *events.ClientOutdated:
		// WhatsApp raised its floor since the version was read, and whatsmeow
		// has stopped reconnecting. Read the version again and, when it moved,
		// reconnect with it; an unchanged one would only be refused again.
		// While pairing, Pair's QR channel reports the failure instead.
		listener.Disconnected()
		if client.Store.ID != nil {
			crash.Go("connecting WhatsApp again", func() { d.reconnectOutdated(client) })
		}
	case *events.HistorySync:
		// Asked for none; dropped unread.
	}
}

// identityChanged keeps a number's move to another phone, by phone number
// where its id is a `@lid` one, and hands the kept list to the listener.
func (d *Device) identityChanged(client *whatsmeow.Client, listener app.Events, evt *events.IdentityChange) {
	d.mu.Lock()
	ids := d.ids
	d.mu.Unlock()
	if ids == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	read := reader{lids: client.Store.LIDs, self: selfOf(client), logger: d.logger}
	phone := read.phoneOf(ctx, evt.JID, types.EmptyJID).String()
	at := evt.Timestamp
	if at.IsZero() {
		at = time.Now()
	}
	if err := ids.record(ctx, phone, at); err != nil {
		d.logger.Warn("whatsapp: a number's move to another phone could not be kept", slog.Any("error", err))
		return
	}
	d.sendIdentitiesWith(ctx, ids, listener)
}

// sendIdentities hands the listener every kept move to another phone.
func (d *Device) sendIdentities(listener app.Events) {
	d.mu.Lock()
	ids := d.ids
	d.mu.Unlock()
	if ids == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	d.sendIdentitiesWith(ctx, ids, listener)
}

func (d *Device) sendIdentitiesWith(ctx context.Context, ids *identities, listener app.Events) {
	changes, err := ids.list(ctx)
	if err != nil {
		d.logger.Warn("whatsapp: the numbers that moved to another phone could not be read", slog.Any("error", err))
		return
	}
	listener.Identities(changes)
}

func (d *Device) handled() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.handling--; d.handling == 0 && d.idle != nil {
		close(d.idle)
		d.idle = nil
	}
}

// reconnectOutdated reconnects client after WhatsApp refused it as outdated,
// once the version it announces has moved.
func (d *Device) reconnectOutdated(client *whatsmeow.Client) {
	if !d.refreshVersion(context.Background()) {
		d.logger.Warn("whatsapp: refused as outdated and no newer web version found; staying offline",
			slog.String("version", store.GetWAVersion().String()))
		return
	}
	if d.current() != client {
		return
	}
	if err := client.Connect(); err != nil {
		d.logger.Warn("whatsapp: reconnecting with the new web version failed", slog.Any("error", err))
	}
}

// selfOf is the paired number's own ids, empty before pairing.
func selfOf(client *whatsmeow.Client) selfIDs {
	var self selfIDs
	if client.Store.ID != nil {
		self.phone = client.Store.ID.ToNonAD()
	}
	self.lid = client.Store.LID.ToNonAD()
	return self
}
