package git_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"

	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Two runner processes over one work folder (the daemon and `runner
// sessions create` on the host, or two of those at once) each create
// sessions on the same repository at the same moment: the first clone, the
// fetches and the worktrees all succeed in both. Regresses if the store is
// only serialised inside one process: the two download it side by side, or
// one cuts a worktree while the other fetches, and git fails ("failed to
// read worktrees/…/commondir", "did not send all necessary objects").
func TestTwoProcessesCreateSessionsOnOneStoreAtOnce(t *testing.T) {
	remote := origin(t)
	layout := domain.Layout{Root: t.TempDir()}
	clients := []*gitadapter.Client{
		gitadapter.New(gitadapter.Options{Layout: layout}),
		gitadapter.New(gitadapter.Options{Layout: layout}),
	}
	for _, c := range clients {
		t.Cleanup(c.Wait)
	}

	const perClient = 6
	var wg sync.WaitGroup
	for n, c := range clients {
		for i := range perClient {
			wg.Go(func() {
				ctx := context.Background()
				slug := fmt.Sprintf("p%d-s%d", n, i)
				if err := c.Ensure(ctx, repo, remote, "main"); err != nil {
					t.Errorf("%s: ensure: %v", slug, err)
					return
				}
				if err := c.Add(ctx, repo, checkout(layout, slug), "oppenheimer/"+slug, "main", "", true); err != nil {
					t.Errorf("%s: add: %v", slug, err)
				}
			})
		}
	}
	wg.Wait()

	for n := range clients {
		for i := range perClient {
			worktree := checkout(layout, fmt.Sprintf("p%d-s%d", n, i))
			if !clients[0].Exists(worktree) {
				t.Errorf("%s is not a worktree", worktree)
			}
		}
	}
}

// A create lists the store's worktrees while another's checkout ends and is
// unlocked, and git gives up on the list: the create asks again and goes on.
// Any other failure, and one that never clears, still ends it. Regresses if
// the list is asked for once ("failed to read 'worktrees/one/locked'"), or for
// ever.
func TestAListLostToAnUnlockIsAskedForAgain(t *testing.T) {
	const lost = "fatal: failed to read 'worktrees/one/locked': No such file or directory"
	for name, tc := range map[string]struct {
		failure  string
		failures int
		works    bool
		// How often git is asked before the create gives up.
		lists int
	}{
		"once":         {failure: lost, failures: 1, works: true},
		"never clears": {failure: lost, failures: 100, lists: 5},
		"another file": {
			failure: "fatal: failed to read 'worktrees/one/commondir': No such file or directory", failures: 1, lists: 1,
		},
		"a lock it may not read": {
			failure: "fatal: failed to read 'worktrees/one/locked': Permission denied", failures: 1, lists: 1,
		},
	} {
		t.Run(name, func(t *testing.T) {
			remote := origin(t)
			layout := domain.Layout{Root: t.TempDir()}
			asked := filepath.Join(t.TempDir(), "asked")
			ctx := t.Context()
			first := gitadapter.New(gitadapter.Options{Layout: layout})
			if err := first.Ensure(ctx, repo, remote, "main"); err != nil {
				t.Fatal(err)
			}
			// The store's history is fetched in the background. It must land
			// before the stand-in git is written, or a fork that holds the
			// script open makes it "text file busy", and before the folders
			// are removed, or it is still writing in them.
			first.Wait()
			flaky := executable(t, t.TempDir(), "git", fmt.Sprintf(`case "$*" in
*"worktree list --porcelain"*)
	echo >>%[1]q
	if [ "$(wc -l <%[1]q)" -le %[2]d ]; then
		echo %[3]q >&2
		echo "branch refs/heads/oppenheimer/one"
		exit 128
	fi ;;
esac
exec git "$@"
`, asked, tc.failures, tc.failure))
			c := gitadapter.New(gitadapter.Options{Layout: layout, Binary: flaky})

			err := c.Add(ctx, repo, checkout(layout, "one"), "oppenheimer/one", "main", "", true)

			if (err == nil) != tc.works {
				t.Errorf("add: %v, want it to work: %t", err, tc.works)
			}
			if lists, _ := os.ReadFile(asked); !tc.works && len(lists) != tc.lists {
				t.Errorf("asked git for the list %d times, want %d", len(lists), tc.lists)
			}
		})
	}
}

// A spare this process made and holds as ready may since have been taken by
// another runner process, and a new one started at the same path that is
// still being checked out. The next create checks what is on disk before
// moving it into the session's folder. Regresses if it trusts its own
// memory: the session gets a worktree with its files missing.
func TestASpareHalfMadeByAnotherProcessIsNotTaken(t *testing.T) {
	remote := origin(t)
	c, layout := spareClient(t)
	ctx := context.Background()
	if err := c.Ensure(ctx, repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	if err := c.Add(ctx, repo, checkout(layout, "one"), "oppenheimer/one", "main", "", true); err != nil {
		t.Fatalf("first add: %v", err)
	}
	c.Wait()
	// What another process's spare looks like part way through its
	// checkout: registered, on the base, its files not all written yet.
	if err := os.Remove(filepath.Join(spareOf(layout), "README.md")); err != nil {
		t.Fatal(err)
	}

	two := checkout(layout, "two")
	if err := c.Add(ctx, repo, two, "oppenheimer/two", "main", "", true); err != nil {
		t.Fatalf("second add: %v", err)
	}

	if _, err := os.Stat(filepath.Join(two, "README.md")); err != nil {
		t.Fatalf("the session's worktree is missing its files: %v", err)
	}
}
