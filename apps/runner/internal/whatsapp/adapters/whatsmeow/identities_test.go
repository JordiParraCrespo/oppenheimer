package whatsmeow

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

// A number's moves to another phone are kept once, the latest of them, newest
// number first, and never more than domain.IdentitiesKept. Breaks if a
// replayed older change hides a newer one (the owner's new phone would pass as
// confirmed), or the table grows without bound.
func TestIdentitiesKeepTheLatestChangeOfEachNumber(t *testing.T) {
	ctx := context.Background()
	db, err := openDB(filepath.Join(t.TempDir(), "whatsapp"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	store, err := newIdentities(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	owner := "34600999888@s.whatsapp.net"
	at := time.Date(2026, 11, 28, 9, 0, 0, 0, time.UTC)
	for _, when := range []time.Time{at, at.Add(-time.Hour)} {
		if err := store.record(ctx, owner, when); err != nil {
			t.Fatal(err)
		}
	}
	for i := range domain.IdentitiesKept {
		if err := store.record(ctx, fmt.Sprintf("3461%07d@s.whatsapp.net", i), at.Add(-2*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	changes, err := store.list(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(changes) != domain.IdentitiesKept {
		t.Fatalf("kept %d", len(changes))
	}
	if changes[0].Phone != owner || !changes[0].At.Equal(at) {
		t.Fatalf("newest is %+v", changes[0])
	}
}
