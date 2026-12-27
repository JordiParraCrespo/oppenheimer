//go:build unix

package git_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// cutBranch is the branch of the session whose create is cut short.
const cutBranch = "oppenheimer/cut"

// commitFiles lands files on the origin's main.
func commitFiles(t *testing.T, remote string, files map[string]string) {
	t.Helper()
	work := filepath.Join(t.TempDir(), "commit")
	git(t, "", "clone", "-q", remote, work)
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(work, name), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	git(t, work, "add", ".")
	git(t, work, "-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "-q", "-m", "files")
	git(t, work, "push", "-q", "origin", "HEAD:refs/heads/main")
}

// smudge makes script what the store's checkouts pass slow.txt through, which
// is how a test stops git with some of the files written and some not.
func smudge(t *testing.T, store, script string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "smudge")
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script+"\n"), 0o700); err != nil { //nolint:gosec // a script git runs
		t.Fatal(err)
	}
	git(t, store, "config", "filter.slow.smudge", path)
}

// cutShort leaves what a create leaves at the session's path when it ends
// half-way through writing the files: of a worktree being added, or of a spare
// being claimed; by a cancel, or with git killed outright, as a runner that
// dies takes it.
func cutShort(t *testing.T, claim, kill bool) (*gitadapter.Client, domain.Layout, string) {
	t.Helper()
	ctx := t.Context()
	remote := origin(t)
	commitFiles(t, remote, map[string]string{
		".gitattributes": "slow.txt filter=slow\n", "a.txt": "one\n", "slow.txt": "one\n", "z.txt": "one\n",
	})
	c, layout := client(t)
	if claim {
		c, layout = spareClient(t)
	}
	if err := c.Ensure(ctx, repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	store := layout.Store(repo)
	c.Wait() // the background deepen writes the store's config
	if claim {
		if err := c.Add(ctx, repo, checkout(layout, "one"), "oppenheimer/one", "main", "", true); err != nil {
			t.Fatal(err)
		}
		c.Wait()
		commitFiles(t, remote, map[string]string{"a.txt": "two\n", "new.txt": "two\n", "slow.txt": "two\n", "z.txt": "two\n"})
		if err := c.Ensure(ctx, repo, "", "main"); err != nil {
			t.Fatal(err)
		}
		c.Wait()
	}
	path := checkout(layout, "cut")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}

	if kill {
		smudge(t, store, "kill -KILL 0")
		args, dir := []string{"worktree", "add", "--no-track", "-b", cutBranch, path, "origin/main"}, store
		if claim {
			git(t, store, "worktree", "move", spareOf(layout), path)
			args, dir = []string{"checkout", "--no-track", "-b", cutBranch, "origin/main"}, path
		}
		cmd := exec.Command("git", args...)
		cmd.Dir, cmd.SysProcAttr = dir, &syscall.SysProcAttr{Setpgid: true}
		if out, err := cmd.CombinedOutput(); err == nil {
			t.Fatalf("git was not killed:\n%s", out)
		}
	} else {
		writing := filepath.Join(t.TempDir(), "writing")
		smudge(t, store, "touch '"+writing+"'; sleep 30")
		adding, cancel := context.WithCancel(ctx)
		defer cancel()
		go func() {
			for ctx.Err() == nil {
				if _, err := os.Stat(writing); err == nil {
					cancel()
					return
				}
				time.Sleep(time.Millisecond)
			}
		}()
		if err := c.Add(adding, repo, path, cutBranch, "main", "", true); err == nil {
			t.Fatal("the add was not cut short")
		}
	}
	smudge(t, store, "cat")
	return c, layout, path
}

func eachCut(t *testing.T, run func(t *testing.T, claim, kill bool)) {
	for name, cut := range map[string]struct{ claim, kill bool }{
		"an add, cancelled": {}, "an add, killed": {kill: true},
		"a claim, cancelled": {claim: true}, "a claim, killed": {claim: true, kill: true},
	} {
		t.Run(name, func(t *testing.T) { run(t, cut.claim, cut.kill) })
	}
}

// The next create of the session makes its worktree whole at the first try.
// Regresses if what a dead git left is taken for a worktree: the lock on its
// index failed the first restart, and the second started the agent among
// missing files.
func TestTheNextAddMakesAWorktreeCutShortWhole(t *testing.T) {
	eachCut(t, func(t *testing.T, claim, kill bool) {
		c, layout, path := cutShort(t, claim, kill)

		if err := c.Add(t.Context(), repo, path, cutBranch, "main", "", true); err != nil {
			t.Fatalf("add again: %v", err)
		}

		if out := git(t, path, "status", "--porcelain"); out != "" {
			t.Fatalf("the worktree is not whole:\n%s", out)
		}
		if got := strings.TrimSpace(git(t, path, "rev-parse", "--abbrev-ref", "HEAD")); got != cutBranch {
			t.Fatalf("branch = %q", got)
		}
		if got, want := head(t, path, "HEAD"), head(t, layout.Store(repo), "origin/main"); got != want {
			t.Fatalf("cut from %s, want %s", got, want)
		}
		if list := git(t, layout.Store(repo), "worktree", "list", "--porcelain"); strings.Contains(list, "locked") {
			t.Fatalf("still locked:\n%s", list)
		}
	})
}

// A close removes one with nothing asked of the person. Regresses if git is
// asked, which reads the files half written as somebody's changes and refuses:
// the session is gone from the console and its checkout stays for good.
func TestAWorktreeCutShortIsRemoved(t *testing.T) {
	eachCut(t, func(t *testing.T, claim, kill bool) {
		c, layout, path := cutShort(t, claim, kill)

		if err := c.RemoveUnfinished(t.Context(), repo, path, cutBranch); err != nil {
			t.Fatalf("remove: %v", err)
		}

		if c.Exists(path) {
			t.Fatal("the worktree is still there")
		}
		if list := git(t, layout.Store(repo), "worktree", "list", "--porcelain"); strings.Contains(list, path) {
			t.Fatalf("still registered:\n%s", list)
		}
	})
}

// One that was made whole goes too, unless somebody changed it since, whatever
// branch they left it on.
func TestAFinishedWorktreeSomebodyChangedIsKept(t *testing.T) {
	for name, tc := range map[string]struct {
		change func(t *testing.T, path string)
		kept   bool
	}{
		"nobody": {func(*testing.T, string) {}, false},
		"a new file": {func(t *testing.T, path string) {
			if err := os.WriteFile(filepath.Join(path, "mine.txt"), nil, 0o600); err != nil {
				t.Fatal(err)
			}
		}, true},
		"a new file, detached": {func(t *testing.T, path string) {
			git(t, path, "checkout", "-q", "--detach")
			if err := os.WriteFile(filepath.Join(path, "mine.txt"), nil, 0o600); err != nil {
				t.Fatal(err)
			}
		}, true},
	} {
		t.Run(name, func(t *testing.T) {
			c, layout := client(t)
			if err := c.Ensure(t.Context(), repo, origin(t), "main"); err != nil {
				t.Fatal(err)
			}
			path := checkout(layout, "whole")
			if err := c.Add(t.Context(), repo, path, cutBranch, "main", "", true); err != nil {
				t.Fatal(err)
			}
			tc.change(t, path)

			err := c.RemoveUnfinished(t.Context(), repo, path, cutBranch)

			if kept := c.Exists(path); kept != tc.kept || (err != nil) != tc.kept {
				t.Fatalf("kept = %v, err = %v; want kept %v", kept, err, tc.kept)
			}
		})
	}
}
