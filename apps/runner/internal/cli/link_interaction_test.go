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
	for _, report := range [][]byte{
		[]byte("\x1b[I"),
		[]byte("\x1b[O"),
		[]byte("\x1b[<0;12;5M"),
		[]byte("\x1b[<64;10;20m"),
		{0x1b, 0x5b, 0x4d, 0x20, 0x0d, 0x0a},
		[]byte("\x1b[M \u00b6!"),
		[]byte("\x1b[?62;22c"),
		[]byte("\x1b[24;1R"),
		[]byte("\x1b[?2026;2$y"),
		[]byte("\x1b[2004;1$y"),
		[]byte("\x1b[4;720;1280t"),
		[]byte("\x1b[8;40;140t"),
		[]byte("\x1b[?1u"),
		[]byte("\x1b]11;rgb:0000/0000/0000\x07"),
		[]byte("\x1bP1$r0m\x1b\\"),
	} {
		h.noteInteraction("s1", report)
	}
	if got := interactions(); got != 0 {
		t.Fatalf("expected no events for empty or terminal-report frames, got %d", got)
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
