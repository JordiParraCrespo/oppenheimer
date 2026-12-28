package grok_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Clicking "show full URL" on Grok's sign-in screen replaces it with the
// address itself, watched on Grok 1.0.41: still a wait on the person, and
// the address is offered as the login.
func TestTheRevealedSignInAddressIsBlockedAndOffered(t *testing.T) {
	const address = "https://accounts.x.ai/oauth2/device?user_code=KKG6-57R3"
	state, login := manifest.New(manifest.Options{}).Classify(app.Screen{
		Title: "grok",
		Body:  "Select the URL below with your mouse and copy manually.\n" + address + "\n\nctrl+q  go back\n",
	}, domain.AgentGrok)
	if state != domain.StateBlocked || login != address {
		t.Fatalf("state = %q, login = %q, want blocked and the address Grok printed", state, login)
	}
}

// A terminal that drops the title still shows what Grok is doing on screen.
// Regression: an edit it asks about read as work, so nobody was told.
func TestTheScreensReadWithoutTheirTitles(t *testing.T) {
	classifier := manifest.New(manifest.Options{})
	screens, err := filepath.Glob(filepath.Join("testdata", "screens", "*.txt"))
	if err != nil || len(screens) == 0 {
		t.Fatalf("no saved screens: %v", err)
	}
	for _, path := range screens {
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		want, _, _ := strings.Cut(strings.TrimSuffix(filepath.Base(path), ".txt"), "-")
		if got, _ := classifier.Classify(app.Screen{Body: string(body)}, domain.AgentGrok); string(got) != want {
			t.Errorf("%s without a title = %q, want %s", filepath.Base(path), got, want)
		}
	}
}

// A long draft pushes the line that says a turn runs out of the rows read for
// it, and only the footer still tells. Regression: with no title it read as
// idle, on a guard written as a pattern where the words themselves are matched.
func TestALongDraftDoesNotHideATurn(t *testing.T) {
	body, err := os.ReadFile(filepath.Join("testdata", "screens", "working.txt"))
	if err != nil {
		t.Fatal(err)
	}
	const prompt = "  │ ❯ "
	if !strings.Contains(string(body), prompt) {
		t.Fatal("the saved screen has no prompt to draft in")
	}
	drafted := strings.Replace(string(body), prompt, strings.Repeat("  │ a line of the draft │\n", 12)+prompt, 1)
	if got, _ := manifest.New(manifest.Options{}).Classify(app.Screen{Body: drafted}, domain.AgentGrok); got == domain.StateIdle {
		t.Error("a turn under a long draft reads as idle")
	}
}

// Grok puts the session's name, made from the person's prompt, in its title,
// and an agent may talk about its dialogs: neither is a wait.
func TestWordsAboutAWaitAreNoWait(t *testing.T) {
	body, err := os.ReadFile(filepath.Join("testdata", "screens", "idle-after-command.txt"))
	if err != nil {
		t.Fatal(err)
	}
	quoted := string(body) + "\nI would pick \"always allow\" there.\n"
	if got, _ := manifest.New(manifest.Options{}).Classify(app.Screen{Title: "grok", Body: quoted}, domain.AgentGrok); got == domain.StateBlocked {
		t.Error("a reply that mentions the dialog reads as a wait")
	}
	for _, title := range []string{"Action required - Fix the banner - grok", "Waiting for answers: fix it - grok"} {
		if got, _ := manifest.New(manifest.Options{}).Classify(app.Screen{Title: title, Body: string(body)}, domain.AgentGrok); got != domain.StateIdle {
			t.Errorf("title %q = %q, want idle", title, got)
		}
	}
}
