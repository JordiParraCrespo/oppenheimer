package cli

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	updstate "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/state"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

func quietLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// A release may fail on this machine in the first steps of `run`, before the
// identity is read. Its start has to be counted by then, or the service
// manager restarts it for ever.
func TestAReleaseThatFailsBeforeItsIdentityIsRolledBack(t *testing.T) {
	t.Setenv(EnvHome, t.TempDir())
	t.Setenv("HOME", t.TempDir())

	start := func() (*App, error) {
		app, err := New("1.1.0")
		if err != nil {
			t.Fatal(err)
		}
		// No service manager: the test must not restart this machine's own
		// runner, and the rollback has to work when the restart is refused.
		app.Service = svcapp.New(svcapp.Options{})
		return app, app.Run(context.Background(), quietLogger(), RunOptions{ShutdownTimeout: time.Second})
	}
	paths, err := ResolvePaths()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(paths.Bin(), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, version := range []string{"1.0.0", "1.1.0"} {
		if err := os.WriteFile(filepath.Join(paths.Bin(), "runner-"+version), []byte("#!/bin/sh\n"), 0o700); err != nil { //nolint:gosec // an executable, as installed
			t.Fatal(err)
		}
	}
	if err := os.Symlink("runner-1.1.0", filepath.Join(paths.Bin(), "current")); err != nil {
		t.Fatal(err)
	}
	if err := updstate.New(paths.State()).Save(upddomain.State{From: "1.0.0", To: "1.1.0", Phase: upddomain.PhasePending}); err != nil {
		t.Fatal(err)
	}

	// The machine is not paired, so every start fails reading the identity.
	for range upddomain.MaxAttempts - 1 {
		if _, err := start(); err == nil {
			t.Fatal("the start was meant to fail")
		}
	}
	app, err := start()
	if err != nil {
		t.Fatalf("the last start should end cleanly after rolling back: %v", err)
	}
	if got, err := app.Binaries.Current(); err != nil || got != "1.0.0" {
		t.Fatalf("current = %q (%v), want 1.0.0", got, err)
	}
}

// installing is a versioned directory where every step works at once.
type installing struct {
	*heldDownload
	activated atomic.Int32
}

func (*installing) Stage(context.Context, upddomain.Artifact, string) (string, error) {
	return "staged", nil
}
func (b *installing) Activate(string) error { b.activated.Add(1); return nil }

type switchedActivity struct{ busy atomic.Bool }

func (s *switchedActivity) Snapshot(context.Context) upddomain.Activity {
	if s.busy.Load() {
		return upddomain.Activity{WorkingSessions: 1}
	}
	return upddomain.Activity{}
}

// startUpdateLoop runs the daemon's update loop on a busy host offered a newer
// release, past its health gate and its first check.
func startUpdateLoop(t *testing.T) (*App, *installing, *switchedActivity) {
	t.Helper()
	bins, activity := &installing{}, &switchedActivity{}
	activity.busy.Store(true)
	app := &App{Updates: updapp.New(updapp.Options{
		Releases: offeredRelease{}, Binaries: bins, State: &memoryUpdateState{},
		Version: "1.0.0", Channel: "stable",
	})}
	app.Updates.WaitFor(activity)
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	go app.updateLoop(ctx, quietLogger())
	time.Sleep(upddomain.HealthGate + time.Second)
	synctest.Wait()
	if n := bins.activated.Load(); n != 0 {
		t.Fatalf("updated %d times while a session was working", n)
	}
	return app, bins, activity
}

// Looked for only every six hours, a quiet moment is rarely found, and the
// update lands on whatever is running when the cap ends.
func TestAWaitingUpdateIsAppliedSoonAfterTheHostGoesQuiet(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		_, bins, activity := startUpdateLoop(t)

		activity.busy.Store(false)
		time.Sleep(upddomain.QuietInterval)
		synctest.Wait()
		if n := bins.activated.Load(); n != 1 {
			t.Fatalf("activated %d times, want the update applied once the host went quiet", n)
		}
	})
}

// The control plane's refusal reaches the update loop: the host is offline
// until it updates, so it neither waits for the next check nor for quiet.
func TestARunnerTheControlPlaneRefusesUpdatesAtOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		app, bins, _ := startUpdateLoop(t)

		handler := &linkHandler{app: app, logger: quietLogger()}
		handler.Message(context.Background(), message(t, "hint", map[string]any{"kind": "update_required", "detail": "1..2"}))
		time.Sleep(upddomain.RefusedInterval)
		synctest.Wait()
		if n := bins.activated.Load(); n != 1 {
			t.Fatalf("activated %d times, want the refused runner updated while busy", n)
		}
	})
}

type listedSessions []sessionsdomain.Session

func (l listedSessions) List() []sessionsdomain.Session { return l }

type attachedClients struct {
	counts map[string]int
	err    error
}

func (a attachedClients) Clients(context.Context) (map[string]int, error) { return a.counts, a.err }

func TestAHostIsQuietOnlyWithNoAgentWorkingAndNobodyAttached(t *testing.T) {
	in := func(states ...sessionsdomain.State) listedSessions {
		var sessions listedSessions
		for _, state := range states {
			sessions = append(sessions, sessionsdomain.Session{State: state})
		}
		return sessions
	}
	for name, tc := range map[string]struct {
		activity hostActivity
		quiet    bool
	}{
		"nothing running":        {hostActivity{in(), attachedClients{}}, true},
		"agents at their prompt": {hostActivity{in(sessionsdomain.StateIdle, sessionsdomain.StateDone, sessionsdomain.StateBlocked, sessionsdomain.StateStopped), attachedClients{}}, true},
		"an agent working":       {hostActivity{in(sessionsdomain.StateIdle, sessionsdomain.StateWorking), attachedClients{}}, false},
		"a session starting":     {hostActivity{in(sessionsdomain.StateStarting), attachedClients{}}, false},
		"a terminal attached":    {hostActivity{in(sessionsdomain.StateIdle), attachedClients{counts: map[string]int{"opp-1": 1}}}, false},
		"tmux does not answer":   {hostActivity{in(), attachedClients{err: errors.New("no answer")}}, false},
	} {
		if got := tc.activity.Snapshot(context.Background()).Quiet(); got != tc.quiet {
			t.Errorf("%s: quiet = %v, want %v", name, got, tc.quiet)
		}
	}
}
