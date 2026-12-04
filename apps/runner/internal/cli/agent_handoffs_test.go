package cli

import (
	"os"
	"testing"
)

// A window's handoff is read as often as the session's windows are, and by
// writers that may hold an older snapshot of the session. The regression: the
// first read took the file away, a concurrent write put the window back as
// waiting, and every later read found nothing, so the running agent was
// refused prompts for good. Only the window's next launch clears it.
func TestAHandoffStaysReadableUntilTheWindowsNextLaunch(t *testing.T) {
	h := agentHandoffs{dir: t.TempDir()}
	marker := h.Marker("s-1", 0)
	if h.Started("s-1", 0) {
		t.Fatal("a window that has not written its handoff reads as started")
	}
	if err := os.WriteFile(marker, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for read := range 2 {
		if !h.Started("s-1", 0) {
			t.Fatalf("read %d of a written handoff: not started", read+1)
		}
	}
	if h.Started("s-1", 1) {
		t.Fatal("another window of the session reads as started")
	}
	h.Marker("s-1", 0)
	if h.Started("s-1", 0) {
		t.Fatal("a relaunched window still reads as started from its last launch")
	}
}
