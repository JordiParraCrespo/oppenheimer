package linkhandler

// `terminal.drive`: a bot typing into a blank-terminal session and reading
// its screen back. The host's exec policy decides first (Options.Drivable).
// Answered with `terminal.screen`, or `command.failed`.

import (
	"context"
	"errors"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// laneTerminal is one lane per session: drives of one terminal in order, and
// a retried drive (the same command id) behind the one it repeats.
const laneTerminal = "terminal:"

// errNoDrivePolicy refuses every drive on a handler built without the
// host's policy: a bot types into no shell nobody allowed.
var errNoDrivePolicy = errors.New("this runner was built without a policy for driving terminals")

func (h *Handler) driveTerminal(ctx context.Context, m link.TerminalDrive) {
	if left, ok := h.drives.Get(m.CommandID); ok {
		_ = h.port.Send(left)
		return
	}
	if err := h.drivable(); err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	result, err := h.opts.Sessions.Drive(ctx, m.SessionID, app.DriveRequest{
		Window: m.Window, Text: m.Text, Keys: m.Keys, WaitFor: m.WaitFor,
		Wait: time.Duration(m.WaitSeconds) * time.Second, History: m.History,
	})
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	screen := result.Screen
	if len(screen) > link.TerminalScreenMaxBytes {
		screen = screen[len(screen)-link.TerminalScreenMaxBytes:]
	}
	left := link.TerminalScreen{
		Type: link.TypeTerminalScreen, CommandID: m.CommandID,
		Screen: screen, Matched: result.Matched, WaitedMs: result.Waited.Milliseconds(),
	}
	h.drives.Put(m.CommandID, left)
	_ = h.port.Send(left)
}

func (h *Handler) drivable() error {
	if h.opts.Drivable == nil {
		return errNoDrivePolicy
	}
	return h.opts.Drivable()
}
