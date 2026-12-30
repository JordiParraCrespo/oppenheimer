//go:build unix

package git_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
	"time"

	gitadapter "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/git"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// addAndDie names the work folder in which this test binary, started again,
// is a runner that adds the worktree of cutBranch.
const addAndDie = "OPPENHEIMER_TEST_ADD_AND_DIE"

func addUntilKilled() int {
	layout := domain.Layout{Root: os.Getenv(addAndDie)}
	c := gitadapter.New(gitadapter.Options{Layout: layout})
	if err := c.Add(context.Background(), repo, checkout(layout, "cut"), cutBranch, "main", "", true); err != nil {
		return 1
	}
	return 0
}

// orphan leaves a checkout still being written, whose runner was killed, for
// three seconds more.
func orphan(t *testing.T) (*gitadapter.Client, domain.Layout, string) {
	t.Helper()
	remote := origin(t)
	commitFiles(t, remote, map[string]string{".gitattributes": "slow.txt filter=slow\n", "slow.txt": "one\n"})
	c, layout := client(t)
	if err := c.Ensure(t.Context(), repo, remote, "main"); err != nil {
		t.Fatal(err)
	}
	c.Wait()
	writing := filepath.Join(t.TempDir(), "writing")
	smudge(t, layout.Store(repo), "touch '"+writing+"'; sleep 3; cat")

	runner := exec.Command(os.Args[0]) //nolint:gosec // this test binary
	runner.Env = append(os.Environ(), addAndDie+"="+layout.Root)
	if err := runner.Start(); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(10 * time.Second); !c.Exists(writing); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the checkout never began")
		}
	}
	_ = runner.Process.Kill()
	_ = runner.Wait()
	return c, layout, checkout(layout, "cut")
}

// A session whose runner was killed while its files were being written is
// whole at the first Restart, though the dead runner's git still writes.
// Regresses if that git is left alone: as it ends it removes the new
// checkout's lock, and Restart fails with "unable to write new index file".
func TestAnAddAfterAKilledRunnerIsNotDisturbedByItsGit(t *testing.T) {
	c, layout, path := orphan(t)
	// Longer than the dead runner's git has left, so that it ends meanwhile.
	smudge(t, layout.Store(repo), "sleep 4; cat")

	if err := c.Add(t.Context(), repo, path, cutBranch, "main", "", true); err != nil {
		t.Fatalf("add again: %v", err)
	}
	if out := git(t, path, "status", "--porcelain"); out != "" {
		t.Fatalf("the worktree is not whole:\n%s", out)
	}
}

// A git at a path with a space reads as another program in the process table,
// so the one a killed runner left was never ended.
func TestALeftoverGitIsKnownByAPathWithSpaces(t *testing.T) {
	const mark = "oppenheimer.checkout=0a1b"
	spaced := filepath.Join(t.TempDir(), "Xcode 16.app", "git")
	if err := os.MkdirAll(filepath.Dir(spaced), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(spaced, nil, 0o755); err != nil { //nolint:gosec // a program
		t.Fatal(err)
	}
	table := "  41    41 " + spaced + " -c advice.detachedHead=false -c " + mark + " checkout\n" +
		"  42    42 git -c " + mark + " checkout\n" +
		"  43    41 " + spaced + " -c " + mark + " checkout\n" +
		"  44    44 claude why does " + spaced + " -c " + mark + " hang\n" +
		"  45    45 /usr/bin/claude why does " + spaced + " -c " + mark + " hang\n"
	if got := gitadapter.MarkedGroups(table, mark); !slices.Equal(got, []int{41, 42}) {
		t.Fatalf("ends %v, want the two gits that lead their groups", got)
	}
}
