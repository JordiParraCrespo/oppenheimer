package cli

import (
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

func TestNoteInteractionThrottlesAndSubmits(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	sent := &capturedLink{}
	h := &linkHandler{
		logger:   logger,
		client:   sent,
		reporter: link.NewReporter("run-test", sent, logger),
	}

	interactions := func() int {
		sent.mu.Lock()
		defer sent.mu.Unlock()
		n := 0
		for _, msg := range sent.sent {
			if batch, ok := msg.(link.EventsAppend); ok {
				for _, ev := range batch.Events {
					if ev.Kind == "session.interacted" {
						n++
					}
				}
			}
		}
		return n
	}

	h.noteInteraction("s1", nil)
	if got := interactions(); got != 0 {
		t.Fatalf("expected no events for empty frame, got %d", got)
	}

	h.noteInteraction("s1", []byte("a"))
	if got := interactions(); got != 1 {
		t.Fatalf("expected one session.interacted event, got %d", got)
	}

	h.noteInteraction("s1", []byte("b"))
	if got := interactions(); got != 1 {
		t.Fatalf("expected rapid keystroke to be throttled, got %d", got)
	}

	h.mu.Lock()
	h.interacted["s1"] = time.Now().Add(-(submitThrottle + time.Second))
	h.mu.Unlock()

	h.noteInteraction("s1", []byte("c"))
	if got := interactions(); got != 1 {
		t.Fatalf("expected plain keystroke under interactionThrottle to stay throttled, got %d", got)
	}
	h.noteInteraction("s1", []byte("\r"))
	if got := interactions(); got != 2 {
		t.Fatalf("expected Enter after submitThrottle to report, got %d", got)
	}
}
