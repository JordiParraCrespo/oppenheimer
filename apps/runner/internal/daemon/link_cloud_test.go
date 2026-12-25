package daemon

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Two accounts of one machine each start a session in Claude Code cloud: the
// second start clears what a stopped runner left of its own, never the
// checkout the first account's CLI is reading right now.
func TestACloudStartClearsOnlyItsOwnAccountsLeftovers(t *testing.T) {
	app := &Daemon{Deps: Deps{Homes: personsHomes{},
		Paths:     layout.Paths{Home: t.TempDir()},
		Worktrees: gitadapter.New(gitadapter.Options{Layout: sessionsdomain.Layout{Root: t.TempDir()}}),
	}}
	link := func(account string) *linkHandler {
		return &linkHandler{daemon: app, logger: quietLogger(), identity: pairdomain.Identity{AccountID: account}}
	}
	a, b := link("acct_a"), link("acct_b")
	a.cloudStarts.Store("running", true)
	checkouts := map[string]bool{
		filepath.Join(a.cloudScratchRoot(), "running"):  true,
		filepath.Join(b.cloudScratchRoot(), "leftover"): false,
	}
	for dir := range checkouts {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}

	b.sweepCloudScratch(t.Context(), sessionsdomain.Repository{}, "new")

	for dir, want := range checkouts {
		if _, err := os.Stat(dir); (err == nil) != want {
			t.Errorf("%s kept = %v, want %v", dir, err == nil, want)
		}
	}
}
