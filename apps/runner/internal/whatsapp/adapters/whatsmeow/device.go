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
	"sync"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
)

// DeviceName is how the device is listed under the phone's Linked devices.
const DeviceName = "Oppenheimer"

// maxReconnectErrors caps whatsmeow's linear backoff (2 s per failed attempt)
// at 30 s.
const maxReconnectErrors = 15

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
