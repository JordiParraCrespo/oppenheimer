//go:build unix

package git_test

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Sessions started together on one repository share a fetch, and one started
// later fetches again. Regresses if each fetches in turn, which had the tenth
// wait for ten round trips to GitHub; or if a fetch from before a session was
// asked for is taken for it, which cuts it from a base that has moved.
func TestSessionsStartedTogetherShareAFetch(t *testing.T) {
	remote := origin(t)
	c, layout := client(t)
	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	store := layout.Store(repo)
	asked := filepath.Join(t.TempDir(), "asked")
	pack := filepath.Join(t.TempDir(), "pack")
	if err := os.WriteFile(pack, []byte("#!/bin/sh\necho >> '"+asked+"'\nexec git-upload-pack \"$@\"\n"), 0o700); err != nil { //nolint:gosec // a script git runs
		t.Fatal(err)
	}
	git(t, store, "config", "remote.origin.uploadpack", pack)
	fetches := func() int {
		out, _ := os.ReadFile(asked)
		return strings.Count(string(out), "\n")
	}

	release, err := gitadapter.Lock(c, t.Context(), store)
	if err != nil {
		t.Fatal(err)
	}
	var starting sync.WaitGroup
	for range 5 {
		starting.Go(func() {
			if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
				t.Error(err)
			}
		})
	}
	time.Sleep(200 * time.Millisecond) // each has asked, and waits for the store
	release()
	starting.Wait()
	if got := fetches(); got != 1 {
		t.Fatalf("five sessions started together fetched %d times, want once", got)
	}

	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	if got := fetches(); got != 2 {
		t.Fatalf("a session started later fetched %d times, want once", got-1)
	}
}

// Sessions queued on one store that name different remotes each get their own.
// Regresses if a fetch is shared after the store went over to another remote,
// whose branches took its place.
func TestASharedFetchIsOfTheSameRemote(t *testing.T) {
	one, two := origin(t), origin(t)
	commitFiles(t, two, map[string]string{"two.txt": "two\n"})
	c, layout := client(t)
	if err := c.Ensure(t.Context(), repo, one, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	release, err := gitadapter.Lock(c, t.Context(), layout.Store(repo))
	if err != nil {
		t.Fatal(err)
	}
	var starting sync.WaitGroup
	for _, ask := range []struct{ remote, ref string }{{one, "main"}, {two, ""}, {one, "main"}} {
		starting.Go(func() {
			if err := c.Ensure(t.Context(), repo, ask.remote, ask.ref); err != nil {
				t.Error(err)
			}
		})
		time.Sleep(50 * time.Millisecond) // the store is given in the order asked
	}
	release()
	starting.Wait()

	if got, want := head(t, layout.Store(repo), "origin/main"), head(t, one, "main"); got != want {
		t.Fatalf("origin/main is %s, want %s, the last remote's", got, want)
	}
}

// A session is ready while another's files are still being written. Regresses
// if a checkout holds the store: sessions started together on a large
// repository then get ready one after another.
func TestACheckoutHoldsUpNoOtherSession(t *testing.T) {
	remote := origin(t)
	commitFiles(t, remote, map[string]string{".gitattributes": "slow.txt filter=slow\n", "slow.txt": "one\n"})
	c, layout := client(t)
	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	first, finish := filepath.Join(t.TempDir(), "first"), filepath.Join(t.TempDir(), "finish")
	smudge(t, layout.Store(repo),
		"if mkdir '"+first+"' 2>/dev/null; then while [ ! -e '"+finish+"' ]; do sleep 0.01; done; fi; cat")

	slow := make(chan error, 1)
	go func() {
		slow <- c.Add(t.Context(), repo, checkout(layout, "slow"), "oppenheimer/slow", "main", "", true)
	}()
	for deadline := time.Now().Add(10 * time.Second); !c.Exists(first); {
		if time.Now().After(deadline) {
			t.Fatal("the first checkout never began")
		}
		time.Sleep(time.Millisecond)
	}

	quick := make(chan error, 1)
	go func() {
		quick <- c.Add(t.Context(), repo, checkout(layout, "quick"), "oppenheimer/quick", "main", "", true)
	}()
	select {
	case err := <-quick:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Error("the second session waited for the first one's files")
	}
	if err := os.WriteFile(finish, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := <-slow; err != nil {
		t.Fatal(err)
	}
	for _, slug := range []string{"slow", "quick"} {
		if out := git(t, checkout(layout, slug), "status", "--porcelain"); out != "" {
			t.Errorf("%s is not whole:\n%s", slug, out)
		}
	}
}

// A checkout that fails leaves nothing behind, and the session's next create
// starts clean. Regresses if the worktree stays, registered, on its branch and
// without its files.
func TestACheckoutThatFailsLeavesNoWorktree(t *testing.T) {
	remote := origin(t)
	commitFiles(t, remote, map[string]string{".gitattributes": "slow.txt filter=slow\n", "slow.txt": "one\n"})
	c, layout := client(t)
	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	store, path := layout.Store(repo), checkout(layout, "one")
	git(t, store, "config", "filter.slow.required", "true")
	git(t, store, "config", "filter.slow.clean", "cat")
	smudge(t, store, "exit 1")

	if err := c.Add(t.Context(), repo, path, cutBranch, "main", "", true); err == nil {
		t.Fatal("a checkout that could not write its files passed")
	}
	if list := git(t, store, "worktree", "list", "--porcelain"); c.Exists(path) || strings.Contains(list, path) {
		t.Fatalf("the worktree is still there:\n%s", list)
	}

	smudge(t, store, "cat")
	if err := c.Add(t.Context(), repo, path, cutBranch, "main", "", true); err != nil {
		t.Fatalf("add again: %v", err)
	}
	if out := git(t, path, "status", "--porcelain"); out != "" {
		t.Fatalf("not whole:\n%s", out)
	}
}

// A person's post-checkout hook that fails (a missing tool, a set-up script)
// ended every session of theirs, though git had checked everything out and
// keeps it for its own commands. Both ways to a worktree run it: a new one,
// and a spare moved into place.
func TestAFailingPostCheckoutHookDoesNotEndTheSession(t *testing.T) {
	remote := origin(t)
	layout := domain.Layout{Root: t.TempDir()}
	c := gitadapter.New(gitadapter.Options{Layout: layout, Spares: true})
	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	hooks := t.TempDir()
	hook := "#!/bin/sh\necho ran >> '" + hooks + "/ran'\necho 'husky: not found' >&2\nexit 127\n"
	if err := os.WriteFile(filepath.Join(hooks, "post-checkout"), []byte(hook), 0o755); err != nil { //nolint:gosec // a hook runs
		t.Fatal(err)
	}
	git(t, layout.Store(repo), "config", "core.hooksPath", hooks)

	for i, name := range []string{"first", "second", "third"} {
		path := checkout(layout, name)
		if err := c.Add(t.Context(), repo, path, "oppenheimer/"+name, "main", "", true); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if got := strings.TrimSpace(git(t, path, "rev-parse", "--abbrev-ref", "HEAD")); got != "oppenheimer/"+name {
			t.Fatalf("%s is on %s", name, got)
		}
		if out := git(t, path, "status", "--porcelain"); out != "" {
			t.Fatalf("%s is not whole:\n%s", name, out)
		}
		if list := git(t, layout.Store(repo), "worktree", "list", "--porcelain"); strings.Contains(list, path+"\nlocked") {
			t.Fatalf("%s was left locked:\n%s", name, list)
		}
		ran, err := os.ReadFile(filepath.Join(hooks, "ran"))
		if err != nil || strings.Count(string(ran), "ran") <= i {
			t.Fatalf("the hook did not run for %s: %q %v", name, ran, err)
		}
		// The next one starts from the spare this one leaves.
		c.Wait()
	}
}
