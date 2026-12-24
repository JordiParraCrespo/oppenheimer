// Package trusttest makes the folders the trust tests mark.
package trusttest

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// WorkDir is a folder as the store keys it, symlinks resolved: on macOS the
// temporary directory is under /var, which is /private/var.
func WorkDir(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

// LinkedWorktree is a worktree linked to a regular repository, and that
// repository's main checkout.
func LinkedWorktree(t *testing.T) (work, repo string) {
	t.Helper()
	return WorktreeOf(t, false)
}

// WorktreeOf is a worktree linked to a new repository, bare or not, and the
// folder the agents key that repository by.
func WorktreeOf(t *testing.T, bare bool) (work, repo string) {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git")
	}
	root := WorkDir(t)
	repo = filepath.Join(root, "repo.git")
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), "git", args...) //nolint:gosec // git, with the arguments the test gives it
		cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@t", "GIT_COMMITTER_NAME=t", "GIT_COMMITTER_EMAIL=t@t")
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("git %v: %v", args, err)
		}
		return strings.TrimSpace(string(out))
	}
	if bare {
		git("init", "--quiet", "--bare", repo)
	} else {
		repo = filepath.Join(root, "main")
		git("init", "--quiet", repo)
	}
	tree := git("-C", repo, "hash-object", "-t", "tree", "-w", "--stdin")
	commit := git("-C", repo, "commit-tree", "-m", "x", tree)
	work = filepath.Join(root, "work")
	git("-C", repo, "worktree", "add", "--quiet", "--detach", work, commit)
	return work, repo
}
