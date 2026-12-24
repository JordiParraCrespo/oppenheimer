package whatsmeow

import (
	"context"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

type unheard struct{ app.Events }

// The device of an account whose link restarts is opened again on the same
// file, so the one before it has to have let the file go. What it is asked
// after that is refused rather than read off a closed file.
func TestACloseLetsTheStoreGo(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	first := New(Options{Dir: dir})
	if _, err := first.Open(ctx, unheard{}); err != nil {
		t.Fatal(err)
	}
	if err := first.Put(ctx, inbound("A")); err != nil {
		t.Fatal(err)
	}
	db := first.db
	first.Close()
	if err := db.PingContext(ctx); err == nil {
		t.Fatal("the store is still open after Close")
	}
	if err := first.Put(ctx, inbound("B")); err == nil {
		t.Fatal("a closed device took a message")
	}
	if _, _, err := first.Send(ctx, "34600333444@s.whatsapp.net", "hi", nil); err == nil {
		t.Fatal("a closed device sent a message")
	}
	if first.life.Err() != context.Canceled {
		t.Fatal("a closed device may still reconnect")
	}

	second := New(Options{Dir: dir})
	defer second.Close()
	if _, err := second.Open(ctx, unheard{}); err != nil {
		t.Fatal(err)
	}
	kept, err := second.Pending(ctx, 10)
	if err != nil || len(kept) != 1 || kept[0].Key != domain.KeyOf("34600333444@s.whatsapp.net", "A") {
		t.Fatalf("kept %v (%v), want the message that waited", kept, err)
	}
}

// A device whose store never opened is closed like any other.
func TestACloseBeforeOpenIsNothing(*testing.T) {
	New(Options{}).Close()
}
