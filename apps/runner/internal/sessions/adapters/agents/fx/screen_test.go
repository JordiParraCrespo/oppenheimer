package fx_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// fx keeps its prompt on screen through a turn, so a status line the rules do
// not know reads as a session at rest. These are the lines its docs name and
// no saved screen shows, each put in place of a recorded one. Regression: a
// child session told its parent it had finished when it only compacted.
func TestFxsDocumentedStatusLinesAreNotIdle(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "screens", "working.txt"))
	if err != nil {
		t.Fatal(err)
	}
	var status string
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.Contains(line, "Generating (") {
			status = line
		}
	}
	if status == "" {
		t.Fatal("the saved screen has no status line to replace")
	}
	classifier := manifest.New(manifest.Options{})
	for line, want := range map[string]domain.State{
		"Connection lost":                                                  domain.StateWorking,
		"• Compacting 66% (15s)":                                           domain.StateWorking,
		"⚠ Connection lost · retrying (try 2)":                             domain.StateWorking,
		"Gateway refused the login · retrying in 8s (try 4)":               domain.StateWorking,
		"Conversation too long · compacting, then retrying":                domain.StateWorking,
		"Sign-in expired · waiting 1m 05s · next try in 1m 55s":            domain.StateBlocked,
		"Blocked by the content filter · press Esc and rephrase":           domain.StateBlocked,
		"This request crashed fx twice · Enter to retry, Esc to cancel":    domain.StateBlocked,
		"Interrupted more than a day ago · Enter to resume, Esc to cancel": domain.StateBlocked,
		"⚠ Rate limited · retrying in 1m 05s":                              domain.StateWorking,
		"Connection lost · in 1s (try 2)":                                  domain.StateWorking,
		"• Resuming the interrupted request (try 2)":                       domain.StateWorking,
		"⚠ Blocked by the content filter · Esc, then rephrase":             domain.StateBlocked,
		"  ↑↓ choose   enter run   esc cancel this tu":                     domain.StateBlocked,
		"⚠ Connection lost · stopped after 3 attempts":                     domain.StateIdle,
		"⚠ Connection lost · stream closed · stopped after 2 attempts":     domain.StateIdle,
		"  Connection lost errors now retry twice; tests pass.":            domain.StateIdle,
		"• Running":                domain.StateIdle,
		"Running (2 of 3 pods up)": domain.StateIdle,
	} {
		screen := app.Screen{Body: strings.Replace(string(raw), status, line, 1)}
		if got, _ := classifier.Classify(screen, domain.AgentFx); got != want {
			t.Errorf("%q reads as %q, want %q", line, got, want)
		}
	}
}
