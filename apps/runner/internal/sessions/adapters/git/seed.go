package git

import (
	"context"
	"os"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// remoteEmpty reports a remote with no refs at all: no branch, no tag.
func (c *Client) remoteEmpty(ctx context.Context, repo, url string) bool {
	out, err := c.run(ctx, command{timeout: quickTimeout, repo: repo}, "ls-remote", url)
	return err == nil && strings.TrimSpace(out) == ""
}

// seedAuthor signs the first commit when the host's git names nobody:
// commit-tree refuses to make a commit with no identity.
var seedAuthor = []string{"-c", "user.name=Oppenheimer", "-c", "user.email=runner@oppenheimer.invalid"}

// seed pushes an empty first commit to branch at url, so the branch a session
// is cut from exists and its pull request has a base to target; as the first
// push it also makes branch the repository's default. Empty on purpose, where
// GitHub's "Initialize this repository" adds a README: the session's own
// first commit is the repository's first content. It is made in a scratch
// repository of its own, since a store is only kept once a fetch has landed.
func (c *Client) seed(ctx context.Context, repo, url, branch string) error {
	dir, err := os.MkdirTemp("", "oppenheimer-seed-")
	if err != nil {
		return domain.ErrWorktree.WithDetail("create a directory to seed %s in: %v", repo, err).WithCause(err)
	}
	defer func() { _ = os.RemoveAll(dir) }()
	quick := command{timeout: quickTimeout, dir: dir}
	if _, err := c.run(ctx, command{timeout: quickTimeout}, "init", "--bare", "--quiet", dir); err != nil {
		return err
	}
	tree, err := c.run(ctx, quick, "hash-object", "-w", "-t", "tree", os.DevNull)
	if err != nil {
		return err
	}
	args := []string{"commit-tree", strings.TrimSpace(tree), "-m", "Initial commit"}
	if !c.hasIdentity(ctx, dir) {
		args = append(append([]string{}, seedAuthor...), args...)
	}
	commit, err := c.run(ctx, quick, args...)
	if err != nil {
		return err
	}
	out, err := c.run(ctx, command{timeout: fetchTimeout, dir: dir, repo: repo},
		"push", url, strings.TrimSpace(commit)+":refs/heads/"+branch)
	if err != nil {
		if p := problem.From(err); p.Code != domain.ErrGitCommand.Code {
			return err
		}
		return domain.ErrPushRejected.WithDetail(
			"%s is empty and its first commit could not be pushed to %s: %s",
			repo, branch, lastLine(out, err)).WithCause(err)
	}
	return nil
}

// hasIdentity reports a git configured with the name and email a commit is
// signed with.
func (c *Client) hasIdentity(ctx context.Context, store string) bool {
	for _, key := range []string{"user.name", "user.email"} {
		out, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, "config", "--get", key)
		if err != nil || strings.TrimSpace(out) == "" {
			return false
		}
	}
	return true
}
