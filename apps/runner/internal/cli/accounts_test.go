package cli

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
)

// Unpairing deletes the channel folder an older runner kept only for the
// account it belongs to. The regression either way is a person's: a bot token
// left on disk, or another account's channel deleted.
func TestUnpairingFindsOnlyTheAccountsOwnChannelFolder(t *testing.T) {
	identities, home := pairedMachine(t, "acct_a", "acct_b")
	app := &App{Paths: layout.Paths{Home: home}, Identities: identities}
	shared := app.Paths.Telegram()
	if err := os.MkdirAll(shared, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(shared, ".account"), []byte("acct_a\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	if !app.channelOwnedBy(shared, "acct_a") {
		t.Fatal("the account's own channel folder would be left behind")
	}
	if app.channelOwnedBy(shared, "acct_b") {
		t.Fatal("another account's channel folder would be deleted")
	}
}
