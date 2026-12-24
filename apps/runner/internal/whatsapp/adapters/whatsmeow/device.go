// Package whatsmeow is the host's WhatsApp linked device on whatsmeow, the Go
// implementation of the WhatsApp Web multi-device protocol (mautrix's; the
// route OpenClaw takes with Baileys, its TypeScript twin). It is the only
// package that imports whatsmeow or the SQLite driver; internal/arch holds it
// to that.
//
// # What WhatsApp counts, and how this keeps a number safe
//
// A linked device has no published rate limit: what WhatsApp counts is the
// number, and the way it says "stop" is a 429 (`rate-overlimit`) on a send or,
// worse, a temporary or permanent ban of the number. So the budget is ours:
// domain.SendsPerMinute and domain.SendsPerDay per host, spent in the app
// layer before a send reaches this package, and a 429 refuses the send
// (WA_003, with WhatsApp's words) without a retry. Beyond the budget,
// the device behaves the way OpenClaw found keeps numbers alive:
//
//   - it never shows as online: presence is sent as unavailable on every
//     connect, and it never sends read receipts (nothing here marks read);
//   - it asks for no history and ignores what the phone sends anyway
//     (ManualHistorySyncDownload, events.HistorySync dropped), and the
//     domain drops anything sent before pairing or long before it arrived;
//   - status updates, broadcast lists and newsletters are never handed on;
//   - reconnects back off from 2 s to 30 s, and a logout is final.
package whatsmeow

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

// DeviceName is how the device is listed under the phone's Linked devices.
const DeviceName = "Oppenheimer"

// maxReconnectErrors caps whatsmeow's linear backoff (2 s per failed attempt)
// at 30 s.
const maxReconnectErrors = 15

// chatsSettle is how long the device waits after a change to its groups or
// contacts before it reads the list again: a full contact sync is hundreds of
// events, read once.
const chatsSettle = 3 * time.Second

// chatsEvery is the least time between two reads of the list: each asks
// WhatsApp for every group the number is in, which a busy community could
// otherwise have it ask every few seconds.
const chatsEvery = time.Minute

// groupNameTTL is how long a group's subject is trusted before it is read
// again: a rename shows within the hour.
const groupNameTTL = time.Hour

// Options are the device's settings.
type Options struct {
	// Dir is the WhatsApp state directory, ~/.oppenheimer/state/whatsapp.
	Dir    string
	Logger *slog.Logger
	// HTTPClient fetches the current WhatsApp Web version; nil is a default.
	HTTPClient *http.Client
}

// Device is app.Device and app.Outbox over one SQLite file.
type Device struct {
	opts   Options
	logger *slog.Logger
	// life is what every client connects and reconnects on; Close ends it.
	life context.Context
	end  context.CancelFunc

	mu        sync.Mutex
	db        *sql.DB
	container *sqlstore.Container
	client    *whatsmeow.Client
	events    app.Events
	outbox    *Outbox
	kept      *Kept
	ids       *identities
	handler   uint32
	// handling counts the events being handled; idle, made by Close, is
	// closed when the last of them is done.
	handling int
	idle     chan struct{}

	groups sync.Map // types.JID → groupName

	chatsMu    sync.Mutex
	chatsTimer *time.Timer
	chatsAt    time.Time // when the list was last read
}

type groupName struct {
	name string
	at   time.Time
}

var (
	_ app.Device    = (*Device)(nil)
	_ app.Outbox    = (*Device)(nil)
	_ app.KeptMedia = (*Device)(nil)
)

// New builds the device; nothing is opened until Open.
func New(opts Options) *Device {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	life, end := context.WithCancel(context.Background())
	return &Device{opts: opts, logger: logger, life: life, end: end}
}

func init() {
	// What the phone lists, and what this device asks of history: as little
	// as WhatsApp lets a companion ask for.
	store.DeviceProps.Os = proto.String(DeviceName)
	store.DeviceProps.PlatformType = waCompanionReg.DeviceProps_DESKTOP.Enum()
	store.DeviceProps.RequireFullSync = proto.Bool(false)
	if cfg := store.DeviceProps.HistorySyncConfig; cfg != nil {
		cfg.RecentSyncDaysLimit = proto.Uint32(1)
		cfg.StorageQuotaMb = proto.Uint32(1)
		cfg.SupportCallLogHistory = proto.Bool(false)
		cfg.SupportGroupHistory = proto.Bool(false)
	}
}

// Open opens the store, reads the stored device and starts the outbox.
func (d *Device) Open(ctx context.Context, listener app.Events) (app.Paired, error) {
	db, err := openDB(d.opts.Dir)
	if err != nil {
		return app.Paired{}, err
	}
	container := sqlstore.NewWithDB(db, "sqlite3", waLog.Noop)
	if err := container.Upgrade(ctx); err != nil {
		_ = db.Close()
		return app.Paired{}, fmt.Errorf("whatsapp store: %w", err)
	}
	outbox, err := newOutbox(ctx, db, d.logger)
	if err != nil {
		_ = db.Close()
		return app.Paired{}, err
	}
	kept, err := newKeptMedia(ctx, db)
	if err != nil {
		_ = db.Close()
		return app.Paired{}, err
	}
	ids, err := newIdentities(ctx, db)
	if err != nil {
		_ = db.Close()
		return app.Paired{}, err
	}
	device, err := container.GetFirstDevice(ctx)
	if err != nil {
		_ = db.Close()
		return app.Paired{}, fmt.Errorf("whatsapp store: %w", err)
	}
	d.mu.Lock()
	d.db, d.container, d.events, d.outbox, d.kept, d.ids = db, container, listener, outbox, kept, ids
	retire := d.useClientLocked(device)
	d.mu.Unlock()
	retire()
	if device.ID == nil {
		return app.Paired{}, nil
	}
	return app.Paired{Phone: device.ID.ToNonAD().String(), Name: device.PushName}, nil
}

// refreshVersion asks WhatsApp Web which client version it serves and makes
// the next handshake announce it, the way OpenClaw's gateway passes Baileys'
// fetched version to every socket it opens: WhatsApp refuses a version below
// its floor as outdated (405, "err-client-outdated" while pairing), and the
// floor moves every few weeks. A failure keeps the last version known. It
// reports whether the version changed.
func (d *Device) refreshVersion(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	client := d.opts.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	version, err := whatsmeow.GetLatestVersion(ctx, client)
	if err != nil {
		d.logger.Warn("whatsapp: could not read the current web version; keeping the last known",
			slog.String("version", store.GetWAVersion().String()),
			slog.Any("error", err))
		return false
	}
	return announceVersion(*version)
}

// versionMu guards the version whatsmeow announces, which is process-wide:
// every handshake (Connect, GetQRChannel, whatsmeow's own reconnects) reads it.
var versionMu sync.Mutex

// announceVersion sets the version whatsmeow sends in every handshake and
// reports whether it changed.
func announceVersion(version store.WAVersionContainer) bool {
	versionMu.Lock()
	defer versionMu.Unlock()
	if store.GetWAVersion() == version {
		return false
	}
	store.SetWAVersion(version)
	return true
}

// useClientLocked makes the client for device, replacing any earlier one. The
// caller runs retire once it has let d.mu go: it waits for the events the
// earlier client is having handled, and those take d.mu.
func (d *Device) useClientLocked(device *store.Device) (retire func()) {
	retire = func() {}
	if earlier, handler := d.client, d.handler; earlier != nil {
		retire = func() {
			earlier.RemoveEventHandler(handler)
			earlier.Disconnect()
		}
	}
	client := whatsmeow.NewClient(device, waLog.Noop)
	client.BackgroundEventCtx = d.life
	client.ManualHistorySyncDownload = true
	client.EnableAutoReconnect = true
	client.AutoReconnectHook = func(error) bool {
		client.AutoReconnectErrors = min(client.AutoReconnectErrors, maxReconnectErrors)
		return true
	}
	d.client = client
	d.handler = client.AddEventHandler(func(raw any) { d.onEvent(client, raw) })
	return retire
}

func (d *Device) current() *whatsmeow.Client {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.client
}

// Connect brings the stored device online; whatsmeow keeps it there.
func (d *Device) Connect(ctx context.Context) error {
	client := d.current()
	if client == nil {
		return errors.New("whatsapp store not open")
	}
	if client.Store.ID == nil {
		return errors.New("no device is paired")
	}
	d.refreshVersion(ctx)
	return client.Connect()
}

// Pair makes a fresh device and waits for one of its QR codes to be scanned.
func (d *Device) Pair(ctx context.Context, onCode func(code string, expires time.Time)) (app.Paired, error) {
	d.mu.Lock()
	if d.container == nil {
		d.mu.Unlock()
		return app.Paired{}, errors.New("whatsapp store not open")
	}
	retire := d.useClientLocked(d.container.NewDevice())
	client := d.client
	d.mu.Unlock()
	retire()
	d.refreshVersion(ctx)

	codes, err := client.GetQRChannel(ctx)
	if err != nil {
		return app.Paired{}, err
	}
	if err := client.Connect(); err != nil {
		return app.Paired{}, err
	}
	for item := range codes {
		switch item.Event {
		case whatsmeow.QRChannelEventCode:
			onCode(item.Code, time.Now().Add(item.Timeout).UTC())
		case whatsmeow.QRChannelSuccess.Event:
			if client.Store.ID == nil {
				return app.Paired{}, errors.New("paired, but WhatsApp named no device")
			}
			return app.Paired{Phone: client.Store.ID.ToNonAD().String(), Name: client.Store.PushName}, nil
		case whatsmeow.QRChannelEventError:
			client.Disconnect()
			return app.Paired{}, fmt.Errorf("pairing failed: %w", item.Error)
		default:
			// Timed out, scanned without multidevice, client outdated.
			client.Disconnect()
			return app.Paired{}, fmt.Errorf("pairing ended: %s", item.Event)
		}
	}
	client.Disconnect()
	return app.Paired{}, errors.New("pairing ended")
}

// Logout removes the device from the phone and deletes its keys; when
// WhatsApp cannot be told, the keys are deleted anyway, and the phone drops
// the device once it stops answering.
func (d *Device) Logout(ctx context.Context) error {
	client := d.current()
	if client == nil || client.Store.ID == nil {
		return nil
	}
	err := client.Logout(ctx)
	if err != nil {
		client.Disconnect()
		if deleteErr := client.Store.Delete(ctx); deleteErr != nil {
			return errors.Join(err, deleteErr)
		}
	}
	retire := func() {}
	d.mu.Lock()
	if d.container != nil {
		retire = d.useClientLocked(d.container.NewDevice())
	}
	d.mu.Unlock()
	retire()
	return err
}

// Send sends a text message, quoting the message it replies to when there is
// one.
func (d *Device) Send(ctx context.Context, chatID, text string, quote *domain.Quote) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	to, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	resp, err := client.SendMessage(ctx, to, outgoing(text, quote))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// SendVoice uploads a voice note to WhatsApp's media servers, encrypted
// there as every attachment is, then sends the message that points at it as
// push-to-talk, so the phone draws a playable voice note. The audio is only
// ever in memory: nothing is written to the host's disk.
func (d *Device) SendVoice(ctx context.Context, chatID string, audio []byte, seconds int) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	to, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	uploaded, err := client.Upload(ctx, audio, whatsmeow.MediaAudio)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("the upload failed: %w", rateLimited(err))
	}
	resp, err := client.SendMessage(ctx, to, outgoingVoice(uploaded, seconds, domain.VoiceWaveform(audio), time.Now()))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// React puts emoji under a message in a chat, as the paired number, or
// takes the number's reaction back when emoji is empty. WhatsApp keeps one
// reaction per person on a message, so a new one replaces the last.
func (d *Device) React(ctx context.Context, chatID, messageID, senderID, emoji string) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	chat, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	sender, err := types.ParseJID(senderID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp sender: %w", err)
	}
	resp, err := client.SendMessage(ctx, chat, client.BuildReaction(chat, sender, messageID, emoji))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// rateLimited marks WhatsApp's 429 as domain.ErrRateLimited, which pauses the
// host's sends.
func rateLimited(err error) error {
	if errors.Is(err, whatsmeow.ErrIQRateOverLimit) || strings.Contains(err.Error(), "rate-overlimit") {
		return fmt.Errorf("%w: %w", domain.ErrRateLimited, err)
	}
	return err
}

// Download fetches a voice note or an image from WhatsApp's media servers
// and decrypts it, from the serialized message ref holds. One WhatsApp says
// is past max is refused before anything is downloaded.
func (d *Device) Download(ctx context.Context, kind domain.KeptKind, ref []byte, max int) ([]byte, string, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return nil, "", domain.ErrNotConnected
	}
	media, mimetype, length, err := downloadableOf(kind, ref)
	if err != nil {
		return nil, "", err
	}
	if length > uint64(max) { //nolint:gosec // max is a positive constant
		return nil, "", fmt.Errorf("%d bytes, at most %d", length, max)
	}
	data, err := client.Download(ctx, media)
	if err != nil {
		return nil, "", err
	}
	return data, mimetype, nil
}

// Close disconnects for good and closes the file, once the events being
// handled are done with it: WhatsApp does not send again a message this device
// already decrypted, so one that finds the file closed is lost.
func (d *Device) Close() {
	d.end()
	client := d.current()
	client.Disconnect()
	d.mu.Lock()
	if d.handling > 0 {
		idle := make(chan struct{})
		d.idle = idle
		d.mu.Unlock()
		<-idle
		d.mu.Lock()
	}
	db := d.db
	d.db, d.container, d.client, d.outbox, d.kept, d.ids = nil, nil, nil, nil, nil, nil
	d.mu.Unlock()
	if db != nil {
		_ = db.Close()
	}
}

// the outbox, on the same file

func (d *Device) box() (*Outbox, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.outbox == nil {
		return nil, errors.New("whatsapp store not open")
	}
	return d.outbox, nil
}

// Put keeps a message for the control plane.
func (d *Device) Put(ctx context.Context, message domain.Inbound) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Put(ctx, message)
}

// Pending is what waits for the control plane, oldest first.
func (d *Device) Pending(ctx context.Context, limit int) ([]domain.Inbound, error) {
	box, err := d.box()
	if err != nil {
		return nil, err
	}
	return box.Pending(ctx, limit)
}

// Ack forgets what the control plane stored.
func (d *Device) Ack(ctx context.Context, keys []string) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Ack(ctx, keys)
}

// Clear forgets everything waiting for the control plane.
func (d *Device) Clear(ctx context.Context) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Clear(ctx)
}

// kept media, on the same file

func (d *Device) keptStore() (*Kept, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.kept == nil {
		return nil, errors.New("whatsapp store not open")
	}
	return d.kept, nil
}

// Keep keeps what fetching a voice note or an image takes.
func (d *Device) Keep(ctx context.Context, chatID, id string, media domain.Kept) error {
	kept, err := d.keptStore()
	if err != nil {
		return err
	}
	return kept.Keep(ctx, chatID, id, media)
}

// Find is a kept voice note or image.
func (d *Device) Find(ctx context.Context, kind domain.KeptKind, chatID, id string) (domain.Kept, bool, error) {
	kept, err := d.keptStore()
	if err != nil {
		return domain.Kept{}, false, err
	}
	return kept.Find(ctx, kind, chatID, id)
}

// ClearKept forgets every kept voice note and image.
func (d *Device) ClearKept(ctx context.Context) error {
	kept, err := d.keptStore()
	if err != nil {
		return err
	}
	return kept.ClearKept(ctx)
}

// events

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
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			_ = client.SendPresence(ctx, types.PresenceUnavailable)
		}()
		phone, name := "", client.Store.PushName
		if client.Store.ID != nil {
			phone = client.Store.ID.ToNonAD().String()
		}
		listener.Connected(phone, name)
		d.readChatsSoon(client, listener)
		go d.sendIdentities(listener)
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
			go d.reconnectOutdated(client)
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

// readChatsSoon reads the device's chats once the changes around it settle,
// and no sooner than chatsEvery after the last read.
func (d *Device) readChatsSoon(client *whatsmeow.Client, listener app.Events) {
	d.chatsMu.Lock()
	defer d.chatsMu.Unlock()
	if d.chatsTimer != nil {
		d.chatsTimer.Stop()
	}
	wait := max(chatsSettle, chatsEvery-time.Since(d.chatsAt))
	d.chatsTimer = time.AfterFunc(wait, func() {
		if d.current() != client {
			return
		}
		d.chatsMu.Lock()
		d.chatsAt = time.Now()
		d.chatsMu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		chats, err := readChats(ctx, client)
		if err != nil {
			d.logger.Warn("whatsapp: the number's groups and contacts could not be read", slog.Any("error", err))
			return
		}
		for _, c := range chats {
			if c.Kind == domain.ChatGroup && c.Name != "" {
				if jid, err := types.ParseJID(c.ChatID); err == nil {
					d.groups.Store(jid, groupName{name: c.Name, at: time.Now()})
				}
			}
		}
		listener.Chats(chats)
	})
}

// readChats is the groups the number is in and the people among its
// contacts: groups first, then people, each by name. A person is a contact the
// phone saved (a name of their own, or a business's), never someone only seen
// in a group with the name they gave themselves, and never the number itself.
func readChats(ctx context.Context, client *whatsmeow.Client) ([]domain.KnownChat, error) {
	groups, err := client.GetJoinedGroups(ctx)
	if err != nil {
		return nil, fmt.Errorf("joined groups: %w", err)
	}
	contacts, err := client.Store.Contacts.GetAllContacts(ctx)
	if err != nil {
		return nil, fmt.Errorf("contacts: %w", err)
	}
	self := selfOf(client)
	chats := make([]domain.KnownChat, 0, len(groups)+len(contacts))
	for _, g := range groups {
		if g == nil {
			continue
		}
		chats = append(chats, domain.KnownChat{ChatID: g.JID.ToNonAD().String(), Kind: domain.ChatGroup, Name: g.Name})
	}
	var people []domain.KnownChat
	for jid, contact := range contacts {
		jid = jid.ToNonAD()
		if jid.Server != types.DefaultUserServer || jid == self.phone {
			continue
		}
		name := firstName(contact.FullName, contact.FirstName, contact.BusinessName)
		if name == "" {
			continue
		}
		people = append(people, domain.KnownChat{ChatID: jid.String(), Kind: domain.ChatDirect, Name: name})
	}
	byName := func(a, b domain.KnownChat) int {
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.ChatID, b.ChatID)
	}
	slices.SortFunc(chats, byName)
	slices.SortFunc(people, byName)
	return append(chats, people...), nil
}

func firstName(names ...string) string {
	for _, name := range names {
		if name = strings.TrimSpace(name); name != "" {
			return name
		}
	}
	return ""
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

// clientNames reads names off the client's store and, for groups, WhatsApp.
type clientNames struct {
	d      *Device
	client *whatsmeow.Client
}

func (n clientNames) chatName(chat types.JID) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	chat = chat.ToNonAD()
	if chat.Server == types.GroupServer {
		if cached, ok := n.d.groups.Load(chat); ok {
			if g := cached.(groupName); time.Since(g.at) < groupNameTTL {
				return g.name
			}
		}
		info, err := n.client.GetGroupInfo(ctx, chat)
		if err != nil || info == nil {
			return ""
		}
		n.d.groups.Store(chat, groupName{name: info.Name, at: time.Now()})
		return info.Name
	}
	contact, err := n.client.Store.Contacts.GetContact(ctx, chat)
	if err != nil || !contact.Found {
		return ""
	}
	for _, name := range []string{contact.FullName, contact.FirstName, contact.BusinessName, contact.PushName} {
		if name != "" {
			return name
		}
	}
	return ""
}
