// Package linkhandler is a session's device on the link: `device.attach`
// streams its screen to one browser, `device.input` applies that browser's
// gestures, `device.select` moves the session onto another device, and
// `device.detach` ends the stream.
package linkhandler

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// Handler routes a session's device commands to the devices service. A nil
// service is a host that offers none: its hello does not name the
// capability, and an attach is refused.
type Handler struct {
	devices *app.Service
	port    link.Port
	logger  *slog.Logger
	// repin rewrites the session's note for its agent with the device it has
	// now, after a pick; its environment keeps the serial it started with.
	repin func(sessionID string, device domain.Device)
}

var _ link.Route = (*Handler)(nil)

// New builds the handler. repin may be nil.
func New(devices *app.Service, port link.Port, logger *slog.Logger, repin func(sessionID string, device domain.Device)) *Handler {
	return &Handler{devices: devices, port: port, logger: logger, repin: repin}
}

func (h *Handler) Types() []string {
	return []string{link.TypeDeviceAttach, link.TypeDeviceInput, link.TypeDeviceSelect, link.TypeDeviceDetach}
}

func (h *Handler) Capabilities() []string {
	if h.devices == nil {
		return nil
	}
	return []string{link.CapabilityDeviceScreen}
}

func (h *Handler) LinkUp() {}

func (h *Handler) Handle(msg link.Message) {
	switch msg.Type {
	case link.TypeDeviceAttach:
		var m link.DeviceAttach
		if msg.Decode(&m) == nil {
			// Starting a simulator-server takes seconds: off the read loop.
			streams := h.port.Streams()
			epoch := streams.Epoch()
			go func() {
				if streams.Live(epoch) {
					h.deviceAttach(m, epoch)
				}
			}()
		}
	case link.TypeDeviceInput:
		var m link.DeviceInput
		if msg.Decode(&m) == nil {
			// A gesture takes a round trip to Argent. One lane per device
			// attachment, so a tap and the text after it land in order.
			h.port.Run(fmt.Sprintf("device:%d", m.AttachmentID), func() { h.deviceInput(m) })
		}
	case link.TypeDeviceSelect:
		var m link.DeviceSelect
		if msg.Decode(&m) == nil {
			// Opening the new device's screen takes seconds: off the read
			// loop, on the attachment's lane, so a pick lands after the input
			// sent before it and two picks never overlap.
			h.port.Run(fmt.Sprintf("device:%d", m.AttachmentID), func() { h.deviceSelect(m) })
		}
	case link.TypeDeviceDetach:
		var m link.DeviceDetach
		if msg.Decode(&m) == nil {
			h.dropScreen(m.AttachmentID)
		}
	}
}

// deviceAttachment is one browser watching a session's device: its screen as
// JPEG frames under the attachment id, its input applied to that device.
//
// Frames are latest-wins. A frame waits for credit, and one that is still
// waiting when the next arrives is dropped for it: a viewer on a slow link
// sees fewer frames, never older ones, and the link never queues a backlog of
// a screen nobody has drawn yet. The credit is bytes, as for a PTY, so the
// browser credits each frame once it has drawn it.
//
// A device.select moves the session onto another device and streams its
// screen on the same attachment: the old screen's pump is told it was
// replaced and stops, and a new one starts. Picks run on the attachment's
// lane, behind its input, one at a time.
type deviceAttachment struct {
	id        uint32
	sessionID string
	// life is the attachment's, cancelled when it is dropped.
	life    context.Context
	cancel  context.CancelFunc
	credits chan int

	pumpMu sync.Mutex
	// replaced is closed to stop the screen being streamed now, once a
	// device.select has another to stream in its place.
	replaced chan struct{}
}

// Stop ends the attachment's stream.
func (d *deviceAttachment) Stop() { d.cancel() }

// Credit is the browser's acknowledgement of a frame it drew.
func (d *deviceAttachment) Credit(bytes int) {
	select {
	case d.credits <- bytes:
	default:
		// The pump is behind on credits it has not read; it has plenty.
	}
}

// deviceAttach opens the session's device for one browser: device.info, then
// frames until the browser detaches, the link drops or the stream ends.
func (h *Handler) deviceAttach(m link.DeviceAttach, epoch uint64) {
	if h.devices == nil {
		h.port.Fail(m.CommandID, domain.ErrNoDevice)
		return
	}
	ctx, cancel := context.WithCancel(h.port.Life())
	device, screen, err := h.devices.Watch(ctx, m.SessionID)
	if err != nil {
		cancel()
		h.port.Fail(m.CommandID, err)
		return
	}
	att := &deviceAttachment{id: m.AttachmentID, sessionID: m.SessionID, life: ctx, cancel: cancel, credits: make(chan int, 64)}
	previous, _, ok := h.port.Streams().Add(att.id, epoch, att)
	if !ok {
		cancel()
		_ = screen.Close()
		return
	}
	if previous != nil {
		previous.Stop()
	}

	h.sendDeviceInfo(att, device)
	h.startPump(att, screen)
}

// startPump streams a screen on the attachment in place of the one before.
func (h *Handler) startPump(att *deviceAttachment, screen app.Screen) {
	replaced := make(chan struct{})
	att.pumpMu.Lock()
	previous := att.replaced
	att.replaced = replaced
	att.pumpMu.Unlock()
	if previous != nil {
		close(previous)
	}
	go h.pumpScreen(att.life, att, screen, replaced)
}

// sendDeviceInfo tells the browser which device the attachment shows, and
// which others the session could move to.
func (h *Handler) sendDeviceInfo(att *deviceAttachment, device domain.Device) {
	choices := h.devices.Choices(att.sessionID)
	if len(choices) > maxDeviceChoices {
		choices = choices[:maxDeviceChoices]
	}
	listed := make([]link.DeviceInfoDevices, 0, len(choices))
	for _, c := range choices {
		listed = append(listed, link.DeviceInfoDevices{
			Serial: c.Serial, Name: c.Name, Platform: string(c.Platform), Free: c.Free,
		})
	}
	_ = h.port.Send(link.DeviceInfo{
		Type: link.TypeDeviceInfo, AttachmentID: att.id,
		Serial: device.Serial, Name: device.Name, Platform: string(device.Platform),
		Devices: listed,
	})
}

// maxDeviceChoices is DEVICE_CHOICES_MAX, the most a device.info may list.
const maxDeviceChoices = 32

// deviceSelect moves the attachment's session onto the device the reader
// picked and streams it in place. A pick that cannot be honoured (another
// session took the device meanwhile) leaves the session where it was, and
// the device.info that answers says so. A device that cannot be opened puts
// the session back on the one it had, whose screen is still streaming.
// Every other viewer of the session follows it onto the new device: input
// reaches the session's device, so a screen of the old one would mislead.
func (h *Handler) deviceSelect(m link.DeviceSelect) {
	att := h.screenByID(m.AttachmentID)
	if att == nil || h.devices == nil || att.life.Err() != nil {
		return
	}
	previous, hadOne := h.devices.Held(att.sessionID)
	if _, err := h.devices.Choose(att.sessionID, m.Serial); err != nil {
		h.logger.Info("device pick refused", slog.String("session", att.sessionID), slog.String("serial", m.Serial), slog.Any("error", err))
		if hadOne {
			h.sendDeviceInfo(att, previous)
		}
		return
	}
	device, screen, err := h.devices.WatchHeld(att.life, att.sessionID)
	if err != nil {
		h.logger.Warn("picked device could not be opened", slog.String("session", att.sessionID), slog.String("serial", m.Serial), slog.Any("error", err))
		if hadOne {
			if _, back := h.devices.Choose(att.sessionID, previous.Serial); back == nil {
				h.sendDeviceInfo(att, previous)
				return
			}
		}
		h.endScreen(att, err)
		return
	}
	if att.life.Err() != nil {
		_ = screen.Close()
		return
	}
	if h.repin != nil {
		h.repin(att.sessionID, device)
	}
	h.sendDeviceInfo(att, device)
	h.startPump(att, screen)
	for _, other := range h.screensOf(att.sessionID) {
		if other != att {
			h.followDevice(other)
		}
	}
}

// followDevice streams the session's device now on another of its
// attachments, after a pick on one of them moved the session.
func (h *Handler) followDevice(att *deviceAttachment) {
	device, screen, err := h.devices.WatchHeld(att.life, att.sessionID)
	if err != nil {
		h.endScreen(att, err)
		return
	}
	if att.life.Err() != nil {
		_ = screen.Close()
		return
	}
	h.sendDeviceInfo(att, device)
	h.startPump(att, screen)
}

// screensOf is every attachment watching the session's device.
func (h *Handler) screensOf(sessionID string) []*deviceAttachment {
	var watching []*deviceAttachment
	h.port.Streams().Each(func(_ uint32, st link.Stream) {
		if att, ok := st.(*deviceAttachment); ok && att.sessionID == sessionID {
			watching = append(watching, att)
		}
	})
	return watching
}

// pumpScreen reads the device's frames and sends the newest one each time
// the browser has credit for it, fitted to the width the reader is shown
// (devices.Fit). Only that frame is decoded and scaled: the ones a newer
// frame replaced while the browser drew are dropped as they came.
// It stops when the attachment ends, or quietly when replaced is closed: a
// device.select streams another screen in its place.
func (h *Handler) pumpScreen(ctx context.Context, att *deviceAttachment, screen app.Screen, replaced <-chan struct{}) {
	// Closing the screen also ends the reader below, blocked in Next.
	defer func() { _ = screen.Close() }()
	latest := make(chan []byte, 1)
	ended := make(chan error, 1)
	go func() {
		for {
			frame, err := screen.Next(ctx)
			if err != nil {
				ended <- err
				return
			}
			select {
			case <-latest: // an older frame nobody had credit for
			default:
			}
			latest <- frame
		}
	}()

	unsent := &unsentFrames{logger: h.logger, attachment: att.id}
	window := link.CreditWindow
	for {
		var frame []byte
		select {
		case <-ctx.Done():
			return
		case <-replaced:
			return
		case err := <-ended:
			h.endScreen(att, err)
			return
		case n := <-att.credits:
			window += n
			continue
		case frame = <-latest:
		}
		for window <= 0 {
			select {
			case <-ctx.Done():
				return
			case <-replaced:
				return
			case n := <-att.credits:
				window += n
			case newer := <-latest:
				frame = newer
			}
		}
		fitted, err := h.devices.Fit(frame)
		if err != nil {
			unsent.add(len(frame), err)
			continue
		}
		if link.FrameHeader+len(fitted) > link.MaxFrameBytes {
			unsent.add(len(fitted), errFrameTooLarge)
			continue
		}
		if err := h.port.SendFrame(ctx, att.id, fitted); err != nil {
			if ctx.Err() == nil {
				h.endScreen(att, err)
			}
			return
		}
		window -= len(fitted)
	}
}

// errFrameTooLarge is a fitted frame the link cannot carry.
var errFrameTooLarge = errors.New("larger than the link's frame cap")

// unsentFrames counts the frames one attachment could not send and says so
// in the log: the first, then every unsentEvery-th, so a screen that never
// fits is loud without logging each frame.
type unsentFrames struct {
	logger     *slog.Logger
	attachment uint32
	count      int
}

const unsentEvery = 100

func (u *unsentFrames) add(bytes int, err error) {
	u.count++
	if u.count == 1 || u.count%unsentEvery == 0 {
		u.logger.Warn("device frame not sent",
			slog.Uint64("attachment", uint64(u.attachment)), slog.Int("bytes", bytes),
			slog.Int("limit", link.MaxFrameBytes), slog.Int("unsent", u.count), slog.Any("error", err))
	}
}

// endScreen closes an attachment whose stream ended on the host's side.
func (h *Handler) endScreen(att *deviceAttachment, err error) {
	if !h.dropScreen(att.id) {
		return
	}
	reason := "device stream ended"
	if err != nil && !errors.Is(err, context.Canceled) {
		h.logger.Warn("device stream ended", slog.Uint64("attachment", uint64(att.id)), slog.Any("error", err))
	}
	_ = h.port.Send(link.AttachmentClosed{Type: "attachment.closed", AttachmentID: att.id, Reason: reason})
}

// dropScreen forgets and stops an attachment, and reports whether it was open.
func (h *Handler) dropScreen(id uint32) bool {
	st, ok := h.port.Streams().Take(id, isScreen)
	if ok {
		st.(*deviceAttachment).cancel()
	}
	return ok
}

func (h *Handler) screenByID(id uint32) *deviceAttachment {
	att, _ := h.port.Streams().Get(id).(*deviceAttachment)
	return att
}

func isScreen(st link.Stream) bool { _, ok := st.(*deviceAttachment); return ok }

// deviceInput applies the browser's input to the device of the session the
// attachment is for: the session, not the message, names the device.
func (h *Handler) deviceInput(m link.DeviceInput) {
	att := h.screenByID(m.AttachmentID)
	if att == nil || h.devices == nil {
		return
	}
	err := h.devices.Input(h.port.Life(), att.sessionID, domain.Input{
		Kind: m.Kind, X: m.X, Y: m.Y, ToX: m.ToX, ToY: m.ToY,
		DurationMs: m.DurationMs, Momentum: m.Momentum,
		Text: m.Text, Key: m.Key, Button: m.Button,
	})
	if err != nil {
		h.logger.Warn("device input failed", slog.String("session", att.sessionID), slog.String("kind", m.Kind), slog.Any("error", err))
	}
}
