package daemon

import (
	"context"
	"errors"
	"log/slog"
	"time"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
)

// noteBoot counts this start against an update still waiting for its health
// gate, and goes back to the previous version when the new one has used up its
// attempts. rolledBack then tells the caller to end the process, so the
// service manager starts the version that worked.
//
// stopped is for the caller to defer: it takes the count back when the
// process ends because it was asked to.
func (d *Daemon) noteBoot(ctx context.Context, logger *slog.Logger) (stopped func(), rolledBack bool) {
	updates := d.Recovery
	state, err := updates.NoteBoot(ctx)
	if err != nil {
		logger.Error("update bookkeeping failed", slog.Any("error", err))
	}
	if state.ShouldRollBack(d.Version) {
		// Ending the process starts the previous version even where the
		// service manager refused the restart. Not when the rollback itself
		// failed: this version is then the only one there is.
		if after, err := updates.State(); err == nil && after.Phase == upddomain.PhaseRolled {
			logger.Warn("update rolled back",
				slog.String("from", state.To), slog.String("to", state.From), slog.Int("attempts", state.Attempts))
			return nil, true
		}
	} else if state.Phase == upddomain.PhasePending {
		logger.Info("update pending its health gate",
			slog.String("from", state.From), slog.String("to", state.To),
			slog.Int("attempt", state.Attempts))
	}
	return func() {
		if ctx.Err() == nil {
			return
		}
		if err := updates.NoteStop(); err != nil {
			logger.Warn("could not take back this start's attempt", slog.Any("error", err))
		}
	}, false
}

// hostActivity is what an update waits for: agents at work and terminals
// someone is looking at.
type hostActivity struct {
	sessions interface {
		List() []sessionsdomain.Session
	}
	clients sessionsapp.TerminalClients
	// commands counts what shells on this host and the consoles asked for and
	// is not done yet: a close that is pushing a branch, say.
	commands func() int
}

var _ updapp.Activities = hostActivity{}

// Snapshot implements updapp.Activities.
func (h hostActivity) Snapshot(ctx context.Context) upddomain.Activity {
	var activity upddomain.Activity
	for _, session := range h.sessions.List() {
		if session.State == sessionsdomain.StateWorking || session.State == sessionsdomain.StateStarting {
			activity.WorkingSessions++
		}
	}
	activity.WorkingSessions += h.commands()
	attached, err := h.clients.Clients(ctx)
	if err != nil {
		activity.Unknown = true
		return activity
	}
	for _, n := range attached {
		activity.AttachedClients += n
	}
	return activity
}

// commandsUnderWay counts what the host was asked to do and is still at,
// from its own shells and from every account's console.
func (d *Daemon) commandsUnderWay() int { return d.commands.underWay() + d.links.commandsUnderWay() }

// passHealthGate settles an update still pending once this process has been up
// for upddomain.HealthGate, and reports whether nothing is left to settle.
//
// Up is not enough: a version the control plane does not take, or that fails
// on its way there, leaves the host offline however long it runs. A link that
// held closes the update, and tries that keep failing on the version's own
// account undo it. A control plane that cannot be reached says nothing about
// the version, so the update waits, and so does one the control plane calls
// too old, which the next check replaces.
//
// wentBack says that this version was rolled back, so this process is to end.
func (d *Daemon) passHealthGate(ctx context.Context, logger *slog.Logger) (settled, wentBack bool) {
	if !d.Updates.Pending() {
		return true, false
	}
	reached, failing, away := d.links.reached(!d.linksWanted.none())
	switch {
	case reached:
		if err := d.Updates.MarkHealthy(); errors.Is(err, updapp.ErrApplying) {
			return false, false
		} else if err != nil {
			logger.Error("could not close the pending update", slog.Any("error", err))
			return false, false
		}
		return true, false
	case failing:
		logger.Error("this version cannot link to the control plane; going back to the one before")
		err := d.Updates.RollBackUnlinked(ctx)
		if errors.Is(err, updapp.ErrApplying) {
			return false, false
		}
		if err != nil {
			logger.Error("could not go back to the version before", slog.Any("error", err))
		}
		// Whether or not the service manager took the restart (noteBoot).
		after, readErr := d.Updates.State()
		return err == nil, readErr == nil && after.Phase == upddomain.PhaseRolled
	}
	if !away {
		// Nothing says that it is the control plane: a try that hangs looks
		// like this too, and the attempts are what rolls that back.
		return false, false
	}
	if err := d.Updates.NoteStayedUp(); err != nil && !errors.Is(err, updapp.ErrApplying) {
		logger.Warn("could not record that the new version stayed up", slog.Any("error", err))
	}
	return false, false
}

// updatePart is the update loop as a part of the daemon. It is critical
// because the loop ends to end the process.
func (d *Daemon) updatePart(logger *slog.Logger) lifecycle.Part {
	return lifecycle.Part{Name: "updates", Critical: true, Run: func(ctx context.Context) error {
		d.updateLoop(ctx, logger)
		return nil
	}}
}

// updateLoop keeps the host current: the health gate first, then a check at
// boot and every CheckInterval. An update that has not passed the gate does
// not hold the checks up: a newer release may be what gets the host back. It
// looks again sooner while an update waits
// for a quiet moment, and when the control plane refuses this version. A check
// that fails is logged and retried at the next tick — an unreachable release
// server is not an incident.
//
// It returns before ctx ends only when this version was rolled back, which
// ends the process: the service manager then starts the version before.
func (d *Daemon) updateLoop(ctx context.Context, logger *slog.Logger) {
	gate := time.NewTimer(upddomain.HealthGate)
	defer gate.Stop()
	select {
	case <-ctx.Done():
		return
	case <-gate.C:
	}
	settle := func() (wentBack bool) {
		settled, wentBack := d.passHealthGate(ctx, logger)
		if !settled {
			gate.Reset(upddomain.UnlinkedInterval)
		}
		return wentBack
	}
	if settle() {
		return
	}

	next := time.NewTimer(0)
	defer next.Stop()
	var checked time.Time
	refused := false
	waiting := ""
	for {
		select {
		case <-ctx.Done():
			return
		case <-gate.C:
			if settle() {
				return
			}
			continue
		case <-d.Updates.Refused():
			refused = true
			next.Reset(time.Until(checked.Add(upddomain.RefusedInterval)))
			continue
		case <-next.C:
		}
		plan := d.checkForUpdate(ctx, logger, refused, waiting)
		// A runner still refused hears so again on its next redial.
		checked, refused = time.Now(), false
		switch plan.Action {
		case upddomain.ActionUpdate:
			waiting = plan.To
		case "":
			// The release could not be read, so an update that waited still does.
		default:
			waiting = ""
		}
		if waiting != "" {
			next.Reset(upddomain.QuietInterval)
		} else {
			next.Reset(upddomain.CheckInterval)
		}
	}
}

// checkForUpdate applies the newest release if the host may take it now.
// waiting is the version the last check left waiting for a quiet moment, which
// is not logged again.
func (d *Daemon) checkForUpdate(ctx context.Context, logger *slog.Logger, refused bool, waiting string) upddomain.Plan {
	opts := applyOptions()
	opts.Refused = refused
	if !d.downloads.take(ctx) {
		return upddomain.Plan{}
	}
	defer d.downloads.release()
	plan, err := d.Updates.Apply(ctx, opts)
	switch {
	case plan.Action == upddomain.ActionBlocked:
		logger.Info("update available but not applied", slog.String("to", plan.To), slog.String("reason", plan.Reason))
	case err != nil:
		logger.Warn("update check failed", slog.Any("error", err))
	case plan.Action == upddomain.ActionUpdate && plan.To != waiting:
		logger.Info("update waiting for a quiet moment", slog.String("to", plan.To), slog.String("reason", plan.Reason))
	case plan.Action == upddomain.ActionUpdateNow:
		logger.Info("update applied", slog.String("from", plan.From), slog.String("to", plan.To))
	}
	return plan
}

// applyOptions is the automatic loop's policy: never force. A scheduled
// update waits for a quiet moment; only a person forces one.
func applyOptions() updapp.ApplyOptions { return updapp.ApplyOptions{} }
