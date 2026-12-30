package daemon

import (
	"context"
	"log/slog"
	"time"
)

// unpairedDrain bounds how long an unpaired host waits for the commands it
// was running to return before it stops its sessions anyway.
const unpairedDrain = 30 * time.Second

// unpairedRetry is how long an unpaired host waits before trying again to stop
// a session it could not; it doubles up to unpairedRetryMax. A var so a test
// need not wait a real second.
var (
	unpairedRetry    = time.Second
	unpairedRetryMax = time.Minute
)

// unpaired is a person removing this host, and removing a host stops the
// sessions on it: the control plane has already recorded each one
// stopped, and an agent left running would work where no console can see it.
// Stopping keeps every checkout on disk — it is not a close — unless the
// owner also asked for the machine to be cleaned up (wipe): then every
// session is closed too, its worktree and folder removed, nothing pushed.
//
// The order is the point. Commands in flight are cancelled and the lanes
// closed and drained first, so a create still cloning cannot start its tmux
// session after the stop has already looked; then every session goes. A
// create that got as far as tmux before the cancel is ended by the same stop.
//
// There is no second verdict to try again on, so a stop that fails is retried
// for as long as the daemon lives — which, unpaired, is quietly, until the
// service manager stops it.
func (h *linkHandler) unpaired(ctx context.Context, wipe bool) {
	if h.endLife != nil {
		h.endLife()
	}
	if !h.lanes.close(unpairedDrain) {
		h.logger.Warn("commands were still running when this host was unpaired; stopping its sessions anyway")
	}
	// This account's sessions only: the machine's other accounts are hosts
	// of their own, still paired.
	end, verb := h.view().EndAll, "stopped"
	if wipe {
		end, verb = h.view().WipeAll, "closed and removed"
	}
	wait := unpairedRetry
	for {
		ended, err := end(context.WithoutCancel(ctx))
		if len(ended) > 0 {
			h.logger.Info(verb+" the sessions of this unpaired host", slog.Any("sessions", ended))
		}
		if err == nil {
			return
		}
		h.logger.Error("could not end every session of this unpaired host; trying again",
			slog.Any("error", err), slog.Duration("in", wait))
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = min(wait*2, unpairedRetryMax)
	}
}
