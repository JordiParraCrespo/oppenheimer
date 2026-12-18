package system

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// A home's history lives in the runner's folder, never in the home, and
// keeps the home's own entries only: what breaks this is a `.git` the bot
// could rewrite, a hook in it that runs on the runner's commit, or a commit
// that carries the manual, an install or a deliverable. Needs git 2.28 or
// later (`--initial-branch`).
func TestAHomeIsCommittedOutsideItKeepingOnlyItsOwnEntries(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git 2.28 or later is not installed")
	}
	ctx := context.Background()
	home, gitDir := t.TempDir(), filepath.Join(t.TempDir(), "git")
	repo := BotHomeGit{}
	if err := repo.Init(ctx, gitDir, home, domain.BotHomeGitExclude()); err != nil {
		t.Fatal(err)
	}
	write := func(name, content string) {
		path := filepath.Join(home, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("AGENTS.md", "manual")
	write("SOUL.md", "soul")
	write("projects/invoices/report.py", "print(1)")
	write("envs.noindex/invoices/bin/python", "#!")
	write("files/report.csv", "a,b")
	write("stray.txt", "left at the top")
	write(".git/hooks/pre-commit", "#!/bin/sh\ntouch "+filepath.Join(home, "hooked")+"\n")

	commit, err := repo.Commit(ctx, gitDir, home, "turn t-1")
	committed := commit != ""
	if err != nil || !committed {
		t.Fatalf("commit: %v, %v", committed, err)
	}
	out, err := homeGit(ctx, gitDir, home, "ls-files")
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Fields(out); strings.Join(got, ",") != "SOUL.md,projects/invoices/report.py" {
		t.Errorf("committed %v, want only the home's own entries", got)
	}
	if _, err := os.Stat(filepath.Join(home, "hooked")); err == nil {
		t.Error("a hook in the home ran on the runner's commit")
	}
	if again, err := repo.Commit(ctx, gitDir, home, "turn t-2"); err != nil || again != "" {
		t.Errorf("a turn that changed nothing committed: %v, %v", again, err)
	}
}
