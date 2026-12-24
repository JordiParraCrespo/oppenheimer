package grok_test

import (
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
