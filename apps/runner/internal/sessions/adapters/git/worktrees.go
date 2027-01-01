package git

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Add creates a worktree. A new branch is cut from from, a commit the store
// holds, or when from is empty from the base branch as the store last saw it;
// an existing branch is checked out as it is.
//
// A path is derived from its session's id, so what is already there is that
// session's own, left by an attempt cut short, and a redelivered create takes
// it over rather than refusing it (recovery.go).
func (c *Client) Add(ctx context.Context, repo domain.Repository, path, branch, base, from string, newBranch bool) error {
	if err := repo.Validate(); err != nil {
		return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
	}
	start := startPoint(base)
	if from != "" {
		if err := domain.ValidateCommit(from); err != nil {
			return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
		}
		start = from
	}
	store := c.storeOf(repo)
	want := wanted{path: path, branch: branch, start: start, newBranch: newBranch}
	if newBranch {
		c.awaitSpare(ctx, store)
		if spare, err := c.fromSpare(ctx, store, want); err != nil || spare {
			if err == nil {
				c.warm(ctx, store, base)
			}
			return err
		}
	}
	checkout, err := c.register(ctx, store, want)
	if err != nil || checkout == nil {
		return err
	}
	if err := c.fill(ctx, store, path, checkout); err != nil {
		return err
	}
	c.warm(ctx, store, base)
	return nil
}

// wanted is the worktree an Add is asked for.
type wanted struct {
	path, branch, start string
	newBranch           bool
}

// register makes git's record of the worktree, on its branch, and answers the
// checkout that writes its files (fill), nil when they are already there. Only
// this needs the store's lock: sessions on one repository are registered one
// after another and write their files side by side.
//
// It is locked until its files are written, which is how one cut short is
// known (unmade).
func (c *Client) register(ctx context.Context, store string, want wanted) ([]string, error) {
	release, err := c.lock(ctx, store)
	if err != nil {
		return nil, err
	}
	defer release()
	path, branch := want.path, want.branch
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, domain.ErrWorktree.WithDetail("create %s: %v", filepath.Dir(path), err).WithCause(err)
	}
	found, err := c.inspect(ctx, store, path, branch)
	if err != nil {
		return nil, err
	}
	switch found.kind {
	case refuse:
		return nil, domain.ErrSessionExists.WithDetail("%s", found.reason)
	case adopt:
		return nil, nil
	case claimed:
		if !want.newBranch {
			return nil, domain.ErrSessionExists.WithDetail("%s already exists, on a detached HEAD", path)
		}
		if _, err := c.run(ctx, command{timeout: quickTimeout, dir: store},
			"worktree", "lock", "--reason", lockClaiming, path); err != nil {
			return nil, err
		}
		return c.cutBranch(ctx, store, want), nil
	case recreate:
		if err := c.clear(ctx, store, path, found); err != nil {
			return nil, err
		}
	case vacant:
	}

	args := []string{"worktree", "add", "--lock", "--no-checkout"}
	switch {
	case !want.newBranch:
		args = append(args, path, branch)
	// --no-track: a session's branch is pushed to a branch of its own
	// (push --set-upstream), never pulled from its base, and git's guess at
	// tracking the base fails outright when two refspecs map onto it.
	case c.leftoverBranch(ctx, store, branch, want.start):
		args = append(args, "--no-track", "-B", branch, path, want.start)
	default:
		args = append(args, "--no-track", "-b", branch, path, want.start)
	}
	if _, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, args...); err != nil {
		return nil, err
	}
	return checkoutHead, nil
}

// checkoutHead writes the files of what a new worktree is on. As the checkout
// of a `git worktree add`, it leaves submodules alone whatever the person's
// git is set to.
var checkoutHead = []string{"checkout", "--quiet", "--no-recurse-submodules", "HEAD", "--"}

// fill runs checkout in the registered worktree at path and unlocks it. The
// store's lock is not held: a checkout writes only its own worktree's index and
// files. One that failed is removed, as git removes its own; one that was
// cancelled stays as it is, for the next attempt or a close to find.
func (c *Client) fill(ctx context.Context, store, path string, checkout []string) error {
	done, err := c.turn(ctx)
	if err != nil {
		return err
	}
	_, err = c.run(ctx, command{timeout: fetchTimeout, dir: path, mark: checkoutMark(path)}, checkout...)
	done()
	if err != nil && ctx.Err() == nil && c.hookFailed(ctx, path, checkout, err) {
		c.logger.Warn("a post-checkout hook failed; the session goes on with its files checked out",
			slog.String("worktree", path), slog.Any("error", err))
		err = nil
	}
	if err == nil {
		// One left locked would be taken for half made, with an agent in it.
		_, err = c.run(context.WithoutCancel(ctx), command{timeout: quickTimeout, dir: store}, "worktree", "unlock", path)
	}
	if err == nil || ctx.Err() != nil {
		return err
	}
	if release, lockErr := c.lock(ctx, store); lockErr == nil {
		defer release()
		c.discard(ctx, store, path)
	}
	return err
}

// hookFailed reports whether checkout, which ended with err in the worktree at
// path, did its own work. git runs the person's post-checkout hook last and
// ends with the hook's status, whatever it is, and git's own switch or clone
// keeps the files then. Before the hook git writes the index and then moves
// HEAD, so both are read rather than what a hook printed.
func (c *Client) hookFailed(ctx context.Context, path string, checkout []string, err error) bool {
	var ended *exec.ExitError
	if !errors.As(err, &ended) || !ended.Exited() {
		return false
	}
	quick := command{timeout: quickTimeout, dir: path, stdout: true}
	index, err := c.run(ctx, quick, "rev-parse", "--git-path", "index")
	if err != nil {
		return false
	}
	if index = strings.TrimSpace(index); !filepath.IsAbs(index) {
		index = filepath.Join(path, index)
	}
	// The worktree was added with no index, so one is there only once a
	// checkout wrote every file.
	if _, err := os.Stat(index); err != nil {
		return false
	}
	at := slices.Index(checkout, "-b")
	if at < 0 {
		return true
	}
	// A spare had its index already: here it is the branch that says so.
	head, err := c.run(ctx, quick, "symbolic-ref", "--quiet", "HEAD")
	return err == nil && strings.TrimSpace(head) == "refs/heads/"+checkout[at+1]
}

// turn waits until fewer than maxCheckouts are writing files and answers what
// ends this one. Nobody waits for a store's lock while holding a turn.
func (c *Client) turn(ctx context.Context) (func(), error) {
	select {
	case c.checkouts <- struct{}{}:
		return func() { <-c.checkouts }, nil
	case <-ctx.Done():
		return nil, domain.ErrWorktree.WithDetail("wait for other checkouts: %v", ctx.Err()).WithCause(ctx.Err())
	}
}

// AddDetached checks base out at path on a detached HEAD: a scratch
// checkout no branch is made for and nothing is committed on. A cloud start
// runs `claude --cloud` in one, which takes the session from the commit, and
// removes it (Remove) when the CLI is done.
func (c *Client) AddDetached(ctx context.Context, repo domain.Repository, path, base string) error {
	if err := repo.Validate(); err != nil {
		return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
	}
	store := c.storeOf(repo)
	if err := c.registerDetached(ctx, store, path, startPoint(base)); err != nil {
		return err
	}
	return c.fill(ctx, store, path, checkoutHead)
}

func (c *Client) registerDetached(ctx context.Context, store, path, start string) error {
	release, err := c.lock(ctx, store)
	if err != nil {
		return err
	}
	defer release()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return domain.ErrWorktree.WithDetail("create %s: %v", filepath.Dir(path), err).WithCause(err)
	}
	_, err = c.run(ctx, command{timeout: quickTimeout, dir: store},
		"worktree", "add", "--lock", "--no-checkout", "--detach", path, start)
	return err
}

// Remove deletes a worktree and prunes git's record of it. A worktree someone
// already deleted by hand is only pruned: `worktree remove` refuses a path
// that is not there, and what is left to do is forget it.
//
// A forced remove also deletes a directory git no longer has registered.
// `worktree remove --force` drops the record even when it cannot finish
// deleting the directory (a process still writing into it: "Directory not
// empty"), and every later attempt is then "not a working tree", so the
// session could never close. The leftover's `.git` may name a record git
// has since given to another worktree, so nothing runs git inside it.
//
// One git was killed while adding goes without force too (unmade).
func (c *Client) Remove(ctx context.Context, repo domain.Repository, path string, force bool) error {
	store := c.storeOf(repo)
	quick := command{timeout: quickTimeout, dir: store}
	if record, err := c.recordAt(ctx, store, path); err == nil && record.unmade() {
		return c.removeRecorded(ctx, store, path, record)
	}
	if !c.Exists(path) {
		_, err := c.run(ctx, quick, "worktree", "prune")
		return err
	}
	if force && c.unregistered(ctx, store, path) {
		return c.removeUnregistered(ctx, store, path)
	}
	args := []string{"worktree", "remove"}
	if force {
		args = append(args, "--force")
	}
	args = append(args, path)
	if _, err := c.run(ctx, command{timeout: removeTimeout, dir: store}, args...); err != nil {
		if force && c.unregistered(ctx, store, path) {
			return c.removeUnregistered(ctx, store, path)
		}
		return err
	}
	_, err := c.run(ctx, quick, "worktree", "prune")
	return err
}

// RemoveUnfinished is Remove for the worktree of a create that was cut short,
// on what was to be branch. One left half written goes (unmade): to git it is
// full of changes, and nobody made them. One that was finished goes unless there
// is work in it, which is domain.ErrHasWork: a change, or a commit neither
// origin nor from has. from is a commit or a ref: what the branch was cut from,
// "" for origin's.
func (c *Client) RemoveUnfinished(ctx context.Context, repo domain.Repository, path, branch, from string) error {
	store := c.storeOf(repo)
	record, err := c.recordAt(ctx, store, path)
	if err != nil {
		return err
	}
	if record != nil && !record.unmade() && c.Exists(path) {
		work, err := c.hasWork(ctx, store, path, branch, from)
		if err != nil {
			return err
		}
		if work {
			return domain.ErrHasWork
		}
	}
	return c.Remove(ctx, repo, path, false)
}

// hasWork reports a change in the worktree at path, or a commit that neither
// origin nor from has, checked out there or on branch.
func (c *Client) hasWork(ctx context.Context, store, path, branch, from string) (bool, error) {
	if dirty, err := c.Dirty(ctx, path); err != nil || dirty {
		return dirty, err
	}
	tips := []string{"HEAD"}
	if c.hasBranch(ctx, store, branch) {
		tips = append(tips, "refs/heads/"+branch)
	}
	return c.unsaved(ctx, path, tips, from)
}

// unsaved reports a commit reached from tips that neither origin nor from has;
// "" for origin alone. It is asked in the worktree at path, whose HEAD may be a tip.
func (c *Client) unsaved(ctx context.Context, path string, tips []string, from string) (bool, error) {
	args := append([]string{"rev-list", "--max-count=1"}, tips...)
	args = append(args, "--not", "--remotes=origin")
	if from != "" {
		args = append(args, from)
	}
	out, err := c.run(ctx, command{timeout: quickTimeout, dir: path, stdout: true}, args...)
	return strings.TrimSpace(out) != "", err
}

// unregistered reports a path git has no worktree record of. A listing that
// fails says nothing, so it is not unregistered and git decides as usual.
func (c *Client) unregistered(ctx context.Context, store, path string) bool {
	record, err := c.recordAt(ctx, store, path)
	return err == nil && record == nil
}

// removeUnregistered deletes a worktree directory git has no record of.
func (c *Client) removeUnregistered(ctx context.Context, store, path string) error {
	if err := os.RemoveAll(path); err != nil {
		return domain.ErrWorktree.WithDetail("remove %s: %v", path, err).WithCause(err)
	}
	_, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, "worktree", "prune")
	return err
}

// Exists reports whether the worktree's directory is still on disk. Only a
// path that is not there is gone: a stat that fails for any other reason (a
// permission, an I/O error) may hide a checkout with work in it, so it counts
// as present and the close goes through its usual checks.
func (c *Client) Exists(path string) bool {
	_, err := os.Stat(path)
	return !errors.Is(err, fs.ErrNotExist)
}

// Head is the commit a worktree has checked out.
func (c *Client) Head(ctx context.Context, path string) (string, error) {
	out, err := c.run(ctx, command{timeout: quickTimeout, dir: path}, "rev-parse", "--verify", "HEAD^{commit}")
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(out), nil
}

// Dirty reports uncommitted changes, which closing a session keeps its worktree
// for.
func (c *Client) Dirty(ctx context.Context, path string) (bool, error) {
	out, err := c.run(ctx, command{timeout: quickTimeout, dir: path}, "status", "--porcelain")
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(out) != "", nil
}

// Stray reports a commit checked out at path that neither branch nor origin has.
func (c *Client) Stray(ctx context.Context, path, branch string) (bool, error) {
	from := ""
	if c.hasBranch(ctx, path, branch) {
		from = "refs/heads/" + branch
	}
	return c.unsaved(ctx, path, []string{"HEAD"}, from)
}

// Push publishes the branch and reports whether anything was actually sent.
// A session that produced no commits is not an error — it simply had nothing
// to say — and `--set-upstream` is harmless when the upstream is already set,
// which keeps this one command instead of a check plus a command that can
// disagree with each other.
//
// A push always needs a credential, so one done for no session is refused
// before it reaches the network: the helper would have nothing to ask for,
// and GitHub's refusal would read as work that could not be pushed.
func (c *Client) Push(ctx context.Context, path, branch string) (bool, error) {
	if c.credentialHelper != "" && domain.SessionOf(ctx) == "" {
		return false, credentialRefused("push", "", "")
	}
	out, err := c.run(ctx, command{timeout: fetchTimeout, dir: path}, "push", "--set-upstream", "origin", branch)
	if err != nil {
		return false, pushRejected(out, err)
	}
	return !strings.Contains(out, "Everything up-to-date"), nil
}

// startPoint is the store's view of the base branch, so a session is cut
// from what was just fetched rather than from a stale local ref. base is
// always a branch name, and one may have slashes in it (`claude/x`), so it
// is qualified in full rather than guessed at.
func startPoint(base string) string {
	return "refs/remotes/origin/" + base
}

func pushRejected(out string, err error) error {
	return domain.ErrPushRejected.WithDetail("%s", lastLine(out, err)).WithCause(err)
}
