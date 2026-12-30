package daemon

import (
	"io"
	"log/slog"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// A keystroke the terminal route counts as a person's reaches the control
// plane as `session.interacted` from the terminal, which resets the session's
// idle clock. Lost, a session someone is typing into is stopped as idle.
func TestATerminalInteractionIsReportedToTheControlPlane(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	sent := &capturedLink{}
	h := &linkHandler{logger: logger, client: sent, reporter: link.NewReporter("run-test", sent, logger)}

	h.interacted("s1")

	sent.waitFor(t, "session.interacted", func(m any) bool {
		batch, ok := m.(link.EventsAppend)
		if !ok || batch.SessionID != "s1" {
			return false
		}
		for _, ev := range batch.Events {
			if ev.Kind == "session.interacted" && ev.Payload == `{"source":"terminal"}` {
				return true
			}
		}
		return false
	})
}
