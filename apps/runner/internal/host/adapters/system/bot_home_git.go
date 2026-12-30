package system

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
)

// BotHomeGit keeps a bot's home under git with the system's `git`, its git
// directory given on every call (`--git-dir`, `--work-tree`), so the home
// has no `.git` and nothing in it configures the runner's commits: no hooks
// run and the identity is the runner's.
type BotHomeGit struct{}

var _ app.BotHomeRepo = BotHomeGit{}

// Init makes the repository when it is missing, then writes its exclude file.
func (BotHomeGit) Init(ctx context.Context, gitDir, workTree, exclude string) error {
	if _, err := os.Stat(filepath.Join(gitDir, "HEAD")); errors.Is(err, fs.ErrNotExist) {
		if err := os.MkdirAll(gitDir, 0o700); err != nil {
			return err
		}
		if _, err := homeGit(ctx, gitDir, workTree, "init", "--quiet", "--initial-branch=main"); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	info := filepath.Join(gitDir, "info")
	if err := os.MkdirAll(info, 0o700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(info, "exclude"), []byte(exclude), 0o600)
}

// Commit records everything that changed since the last commit and answers
// the new commit's hash, or "" when nothing changed.
func (BotHomeGit) Commit(ctx context.Context, gitDir, workTree, message string) (string, error) {
	if _, err := homeGit(ctx, gitDir, workTree, "add", "--all"); err != nil {
		return "", err
	}
	status, err := homeGit(ctx, gitDir, workTree, "status", "--porcelain")
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(status) == "" {
		return "", nil
	}
	if _, err := homeGit(ctx, gitDir, workTree, "commit", "--quiet", "--no-verify", "-m", message); err != nil {
		return "", err
	}
	head, err := homeGit(ctx, gitDir, workTree, "rev-parse", "HEAD")
	return strings.TrimSpace(head), err
}

// Bundle writes the home's whole history to path as one file
// (`git bundle create --all`), for keeping it elsewhere.
func (BotHomeGit) Bundle(ctx context.Context, gitDir, workTree, path string) error {
	_, err := homeGit(ctx, gitDir, workTree, "bundle", "create", "--quiet", path, "--all")
	return err
}

// Restore makes the home's repository from a bundle and checks its last
// commit out into the work tree, over whatever is there: for a home laid out
// on a host that has none, from the bundle its last host kept. previous is
// the repository the home had here before ("" for none): a file it tracked
// that the bundle's commit does not was deleted where the home went, and is
// deleted here too, or the next commit would bring it back.
func (g BotHomeGit) Restore(ctx context.Context, gitDir, workTree, bundle, exclude, previous string) error {
	if _, err := os.Stat(filepath.Join(gitDir, "HEAD")); err == nil {
		return errors.New("the home already has a repository")
	}
	if err := g.Init(ctx, gitDir, workTree, exclude); err != nil {
		return err
	}
	if _, err := homeGit(ctx, gitDir, workTree, "bundle", "verify", "--quiet", bundle); err != nil {
		return err
	}
	if _, err := homeGit(ctx, gitDir, workTree, "fetch", "--quiet", "--update-head-ok", bundle, "refs/heads/main:refs/heads/main"); err != nil {
		return err
	}
	if _, err := homeGit(ctx, gitDir, workTree, "reset", "--quiet", "--hard", "main"); err != nil {
		return err
	}
	if previous == "" {
		return nil
	}
	return removeUntracked(ctx, gitDir, previous, workTree)
}

// removeUntracked deletes from the work tree each file the previous
// repository tracked and the restored one does not, and the folders it
// leaves empty. git names the paths relative to the work tree, with no `..`.
func removeUntracked(ctx context.Context, gitDir, previous, workTree string) error {
	before, err := homeGit(ctx, previous, workTree, "ls-files", "-z")
	if err != nil {
		return err
	}
	after, err := homeGit(ctx, gitDir, workTree, "ls-files", "-z")
	if err != nil {
		return err
	}
	kept := map[string]bool{}
	for _, name := range strings.Split(after, "\x00") {
		kept[name] = true
	}
	for _, name := range strings.Split(before, "\x00") {
		if name == "" || kept[name] {
			continue
		}
		file := filepath.Join(workTree, filepath.FromSlash(name))
		if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		for dir := filepath.Dir(file); dir != workTree && strings.HasPrefix(dir, workTree); dir = filepath.Dir(dir) {
			if os.Remove(dir) != nil {
				break
			}
		}
	}
	return nil
}

// Contains fetches the bundle's main beside the home's own and asks git
// whether it is an ancestor of the home's HEAD.
func (BotHomeGit) Contains(ctx context.Context, gitDir, workTree, bundle string) (bool, error) {
	if _, err := homeGit(ctx, gitDir, workTree, "bundle", "verify", "--quiet", bundle); err != nil {
		return false, err
	}
	if _, err := homeGit(ctx, gitDir, workTree, "fetch", "--quiet", bundle, "+refs/heads/main:refs/oppenheimer/kept"); err != nil {
		return false, err
	}
	_, err := homeGit(ctx, gitDir, workTree, "merge-base", "--is-ancestor", "refs/oppenheimer/kept", "HEAD")
	var exit *exec.ExitError
	switch {
	case err == nil:
		return true, nil
	case errors.As(err, &exit) && exit.ExitCode() == 1:
		return false, nil
	default:
		return false, err
	}
}

func homeGit(ctx context.Context, gitDir, workTree string, args ...string) (string, error) {
	full := append([]string{
		"--git-dir", gitDir, "--work-tree", workTree,
		"-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
		"-c", "user.name=Oppenheimer runner", "-c", "user.email=runner@oppenheimer.invalid",
	}, args...)
	cmd := exec.CommandContext(ctx, "git", full...) //nolint:gosec // the program is git; the arguments are the runner's own paths and subcommands
	cmd.Dir = workTree
	cmd.Env = homeGitEnv(os.Environ())
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

// homeGitEnv drops what would point git elsewhere than the home.
func homeGitEnv(base []string) []string {
	env := make([]string, 0, len(base))
	for _, entry := range base {
		name, _, _ := strings.Cut(entry, "=")
		if strings.HasPrefix(name, "GIT_") {
			continue
		}
		env = append(env, entry)
	}
	return env
}
