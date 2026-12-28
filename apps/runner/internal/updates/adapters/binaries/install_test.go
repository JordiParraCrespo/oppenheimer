package binaries_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/adapters/binaries"
)

// The installer runs a downloaded binary once and then again on a second
// install: each leaves that version live. A failure on the version already
// being there would stop every reinstall; promoting a binary that already
// runs from the layout would copy the layout into itself.
func TestTheRunningBinaryBecomesTheLiveOne(t *testing.T) {
	dir, downloaded := t.TempDir(), filepath.Join(t.TempDir(), "runner")
	store, err := binaries.New(binaries.Options{Dir: dir, Name: "runner"})
	if err != nil {
		t.Fatal(err)
	}
	for _, from := range []string{downloaded, downloaded, store.CurrentPath()} {
		if err := os.WriteFile(downloaded, []byte("#!/bin/sh\n"), 0o700); err != nil { //nolint:gosec // a binary is executable
			t.Fatal(err)
		}
		if err := store.InstallRunning(from, "1.2.3"); err != nil {
			t.Fatalf("from %s: %v", from, err)
		}
		if got, err := store.Current(); err != nil || got != "1.2.3" {
			t.Fatalf("from %s: current = %q (%v)", from, got, err)
		}
		if _, err := os.Stat(store.CurrentPath()); err != nil {
			t.Fatalf("from %s: `current` leads nowhere: %v", from, err)
		}
	}
}
