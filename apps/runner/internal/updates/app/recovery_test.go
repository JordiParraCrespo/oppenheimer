package app_test

import (
	"context"
	"errors"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// boot is the process the service manager starts from `current`: the same
// host, running version.
func (h *harness) boot(version string) *app.Service {
	return app.New(app.Options{
		Releases: h.releases, Binaries: h.store, Restarter: h.restarts, State: h.state,
		Version: version, Channel: "stable",
	})
}

// crashUntilRolledBack applies the offered release and boots it until its
// attempts are spent.
func (h *harness) crashUntilRolledBack(t *testing.T, version string) {
	t.Helper()
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatalf("apply: %v", err)
	}
	for range domain.MaxAttempts {
		if _, err := h.boot(version).NoteBoot(context.Background()); err != nil {
			t.Fatalf("boot: %v", err)
		}
	}
	h.wantCurrent(t, "1.0.0")
}

func (h *harness) wantCurrent(t *testing.T, want string) {
	t.Helper()
	if got, err := h.store.Current(); err != nil || got != want {
		t.Fatalf("current = %q (%v), want %s", got, err, want)
	}
}

func pinnedTo(version string) func() string { return func() string { return version } }

func wantBlocked(t *testing.T, err error) {
	t.Helper()
	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "UPD_004" {
		t.Fatalf("err = %v, want UPD_004", err)
	}
}

// The version a host went back to sees the release that failed as newer. If
// it took it again, the host would install, crash and roll back all night.
func TestARolledBackReleaseIsNotInstalledAgain(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	h.crashUntilRolledBack(t, "1.1.0")

	_, err := h.boot("1.0.0").Apply(context.Background(), app.ApplyOptions{})
	wantBlocked(t, err)
	h.wantCurrent(t, "1.0.0")

	// The release that fixes it is taken as any other.
	rs.version = "1.1.1"
	if _, err := h.boot("1.0.0").Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatalf("the next release: %v", err)
	}
	h.wantCurrent(t, "1.1.1")
}

// `runner update --rollback` leaves a version a person did not want; the next
// check must not bring it back.
func TestAVersionAPersonRolledBackIsNotInstalledAgain(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	updated := h.boot("1.1.0")
	if err := updated.MarkHealthy(); err != nil {
		t.Fatal(err)
	}
	if err := updated.Rollback(context.Background()); err != nil {
		t.Fatal(err)
	}

	_, err := h.boot("1.0.0").Apply(context.Background(), app.ApplyOptions{})
	wantBlocked(t, err)
	h.wantCurrent(t, "1.0.0")
}

// Update runner in the console names no version, so it keeps a pin; a
// rollback is not a pin, and the person asking may try the release again.
func TestAPersonMayTryARolledBackReleaseAgain(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	h.crashUntilRolledBack(t, "1.1.0")

	if _, err := h.boot("1.0.0").Apply(context.Background(), app.ApplyOptions{Force: true, KeepPin: true}); err != nil {
		t.Fatalf("forced apply: %v", err)
	}
	h.wantCurrent(t, "1.1.0")
}

// A restart someone asked for, or a reboot, ends the process with a signal.
// Counted as a crash, one restart in the first five minutes would undo a good
// release.
func TestAStopOnRequestIsNotAFailedAttempt(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	for range domain.MaxAttempts + 1 {
		booted := h.boot("1.1.0")
		if _, err := booted.NoteBoot(context.Background()); err != nil {
			t.Fatal(err)
		}
		if err := booted.NoteStop(); err != nil {
			t.Fatal(err)
		}
	}
	h.wantCurrent(t, "1.1.0")

	// Crashes still count, and still roll back.
	for range domain.MaxAttempts {
		if _, err := h.boot("1.1.0").NoteBoot(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	h.wantCurrent(t, "1.0.0")
}

// The old version is stopped by the update it just applied: that stop must
// leave the new version's record alone.
func TestTheStopAnUpdateCausesLeavesItsRecord(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	before, _ := h.state.Load()
	if err := h.svc.NoteStop(); err != nil {
		t.Fatal(err)
	}
	if after, _ := h.state.Load(); after != before {
		t.Fatalf("state = %+v, want it as the update left it: %+v", after, before)
	}
}

// A disk that fills between the switch back and its record leaves the update
// pending with its attempts spent. The old version closes it as the rollback
// it was, or it would install the release again.
func TestARollbackWhoseRecordWasLostIsStillARollback(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if err := h.state.Save(domain.State{
		From: "1.0.0", To: "1.1.0", Phase: domain.PhasePending, Attempts: domain.MaxAttempts,
	}); err != nil {
		t.Fatal(err)
	}
	old := h.boot("1.0.0")
	if _, err := old.NoteBoot(context.Background()); err != nil {
		t.Fatal(err)
	}
	_, err := old.Apply(context.Background(), app.ApplyOptions{})
	wantBlocked(t, err)
}

// A control plane that refused this version leaves the host unreachable, so
// the update waits for neither a quiet moment nor a pin. It still does not
// bring back a release that failed here.
func TestARefusedRunnerUpdatesPastTheWindowAndThePin(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	pinnedAndBusy := func() *app.Service {
		return app.New(app.Options{
			Releases: h.releases, Binaries: h.store, Restarter: h.restarts, State: h.state,
			Version: "1.0.0", Channel: "stable", Pinned: pinnedTo("1.0.0"), Activities: busyHost{},
		})
	}
	if _, err := pinnedAndBusy().Apply(context.Background(), app.ApplyOptions{Refused: true}); err != nil {
		t.Fatalf("apply: %v", err)
	}
	h.wantCurrent(t, "1.1.0")

	for range domain.MaxAttempts {
		if _, err := h.boot("1.1.0").NoteBoot(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	_, err := pinnedAndBusy().Apply(context.Background(), app.ApplyOptions{Refused: true})
	wantBlocked(t, err)
	h.wantCurrent(t, "1.0.0")
}

// The cap is what keeps a busy host from running an old version for ever.
// Neither `runner update --check` from another process nor a download that
// failed may start its day again.
func TestTheWaitForAQuietMomentIsNotStartedAgain(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	h.svc.WaitFor(busyHost{})
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	waiting, _ := h.state.Load()
	if waiting.WaitingSince.IsZero() {
		t.Fatal("the wait was not recorded")
	}

	byHand := h.boot("1.0.0")
	if _, err := byHand.Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	rs.corrupt = true
	if _, err := byHand.Apply(context.Background(), app.ApplyOptions{}); err == nil {
		t.Fatal("the download was meant to fail")
	}
	if after, _ := h.state.Load(); !after.WaitingSince.Equal(waiting.WaitingSince) {
		t.Fatalf("waiting since %v, want %v", after.WaitingSince, waiting.WaitingSince)
	}
}

// A pin is set from another process, often right after a rollback. A daemon
// that had read it at its start would install what was just rolled back.
func TestAPinSetWhileTheRunnerRunsHoldsTheNextCheck(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	pin := ""
	running := app.New(app.Options{
		Releases: h.releases, Binaries: h.store, Restarter: h.restarts, State: h.state,
		Version: "1.0.0", Channel: "stable", Pinned: func() string { return pin },
	})
	pin = "1.0.0"
	_, err := running.Apply(context.Background(), app.ApplyOptions{})
	wantBlocked(t, err)
	h.wantCurrent(t, "1.0.0")
}

// An update that never reached the control plane is replaced by the next one.
// If that one fails too, the host needs the last version that worked, not the
// one that could not connect.
func TestAnUpdateOverAnUnprovenOneRollsBackToTheLastGoodVersion(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	unproven := h.boot("1.1.0")
	if _, err := unproven.NoteBoot(context.Background()); err != nil {
		t.Fatal(err)
	}
	rs.version = "1.2.0"
	if _, err := unproven.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	h.wantCurrent(t, "1.2.0")
	if err := h.boot("1.2.0").RollBackUnlinked(context.Background()); err != nil {
		t.Fatal(err)
	}
	h.wantCurrent(t, "1.0.0")
}

// A host that is offline for days still reboots. Counted as crashes, its
// reboots would undo a release nothing is wrong with.
func TestAVersionThatStayedUpStartsItsAttemptsOver(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	if _, err := h.svc.Apply(context.Background(), app.ApplyOptions{}); err != nil {
		t.Fatal(err)
	}
	for range domain.MaxAttempts + 1 {
		booted := h.boot("1.1.0")
		if _, err := booted.NoteBoot(context.Background()); err != nil {
			t.Fatal(err)
		}
		if err := booted.NoteStayedUp(); err != nil {
			t.Fatal(err)
		}
	}
	h.wantCurrent(t, "1.1.0")
	if !h.boot("1.1.0").Pending() {
		t.Fatal("the update was closed though nothing reached the control plane")
	}
}

// killedByItsOwnRestart is the service manager restarting the runner that
// asked: the runner is told to stop, which ends the command it asked with.
type killedByItsOwnRestart struct{ stop context.CancelFunc }

func (r killedByItsOwnRestart) Restart(ctx context.Context) error {
	r.stop()
	return ctx.Err()
}

func TestARestartThatEndsTheRunnerAskingIsNotAFailedUpdate(t *testing.T) {
	rs := newReleaseServer(t, "1.1.0")
	h := newHarness(t, rs, "1.0.0")
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	asking := app.New(app.Options{
		Releases: h.releases, Binaries: h.store, Restarter: killedByItsOwnRestart{stop}, State: h.state,
		Version: "1.0.0", Channel: "stable",
	})
	if _, err := asking.Apply(ctx, app.ApplyOptions{}); err != nil {
		t.Fatalf("the update that restarted the runner was reported as failed: %v", err)
	}
	h.wantCurrent(t, "1.1.0")
}
