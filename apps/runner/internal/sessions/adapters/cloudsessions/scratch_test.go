package cloudsessions

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// noGit has no record of any checkout, so what is on disk is deleted outright.
type noGit struct{ Worktrees }

func (noGit) Remove(context.Context, domain.Repository, string, bool) error {
	return errors.New("not a working tree")
}

// Two accounts of one machine each start a session in Claude Code cloud: the
// second start clears what a stopped runner left of its own, never the
// checkout the first account's CLI is reading right now.
func TestACloudStartClearsOnlyItsOwnAccountsLeftovers(t *testing.T) {
	dir := t.TempDir()
	link := func(account string) *Handler {
		h := newHandler(dir, account, &told{})
		h.opts.Worktrees = noGit{}
		return h
	}
	a, b := link("acct_a"), link("acct_b")
	a.starts.Store("running", true)
	checkouts := map[string]bool{
		filepath.Join(a.scratchRoot(), "running"):  true,
		filepath.Join(b.scratchRoot(), "leftover"): false,
	}
	for dir := range checkouts {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}

	b.sweepScratch(t.Context(), domain.Repository{}, "new")

	for dir, want := range checkouts {
		if _, err := os.Stat(dir); (err == nil) != want {
			t.Errorf("%s kept = %v, want %v", dir, err == nil, want)
		}
	}
}
