package cli

import (
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/daemon"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	svcapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/service/app"

	updstate "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/state"

	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
)

// A release may fail on this machine in the first steps of `run`, before the
// identity is read. Its start has to be counted by then, or the service
// manager restarts it for ever.
func TestAReleaseThatFailsBeforeItsIdentityIsRolledBack(t *testing.T) {
	t.Setenv(layout.EnvHome, t.TempDir())
	t.Setenv("HOME", t.TempDir())

	start := func() (*App, error) {
		app, err := New("1.1.0")
		if err != nil {
			t.Fatal(err)
		}
		// No service manager: the test must not restart this machine's own
		// runner, and the rollback has to work when the restart is refused.
		app.Service = svcapp.New(svcapp.Options{})
		return app, app.Run(context.Background(), slog.New(slog.NewTextHandler(io.Discard, nil)), daemon.RunOptions{ShutdownTimeout: time.Second})
	}
	paths, err := layout.ResolvePaths()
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
