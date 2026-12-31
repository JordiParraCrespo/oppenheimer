package git

// What an earlier attempt left at a worktree's path, and what Add does about
// it. A create can be cut short anywhere — a runner killed, a context ended —
// and the next attempt for the same session arrives at the same path, since
// the path is derived from the session id; pathKind is what Add can find
// there.

import (
	"context"
	"os"
	"path/filepath"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// lockInitializing is the reason git writes on a worktree it is adding and
// removes once the add has finished. Still there, the add was killed.
const lockInitializing = "initializing"

// lockAdding is the reason git gives a worktree added with --lock, which is
// how register adds one. git 2.34 is the first that takes another reason.
const lockAdding = "added with --lock"

// lockClaiming is the runner's own, for the same purpose, on a spare it is
// making into a session's worktree (claim).
const lockClaiming = "claimed by a session that is being created"

type pathKind int

const (
	// vacant: nothing at the path, nothing registered for it.
	vacant pathKind = iota
	// adopt: this session's worktree, registered on its branch, on disk.
	adopt
	// recreate: something to clear before a fresh add — a registration
	// whose directory is gone or that git had not finished making, or an
	// empty directory git never registered.
	recreate
	// refuse: something that is not this session's to take over.
	refuse
	// claimed: a spare worktree moved to this session's path by a claim
	// that was cut short before it checked out the session's branch, by a
	// runner from before lockClaiming.
	claimed
)

// found is what inspect saw at a path.
type found struct {
	kind   pathKind
	record *worktreeRecord
	reason string
}

// unmade reports a worktree whose making was cut short. What is there is some
// of the files, perhaps no `.git` among them, and the dead git's lock on the
// index, so it is made again rather than completed. No agent starts in a
// worktree before the lock is gone, so there is no work in it.
func (r *worktreeRecord) unmade() bool {
	if r == nil || !r.locked {
		return false
	}
	return r.lockReason == lockInitializing || r.lockReason == lockAdding || r.lockReason == lockClaiming
}

// worktreeRecord is one entry of `git worktree list --porcelain`.
type worktreeRecord struct {
	path   string
	branch string
	// Set by recordAt.
	locked     bool
	lockReason string
}

// inspect decides what is at path for a worktree on branch.
func (c *Client) inspect(ctx context.Context, store, path, branch string) (found, error) {
	record, err := c.recordAt(ctx, store, path)
	if err != nil {
		return found{}, err
	}
	_, statErr := os.Stat(path)
	onDisk := statErr == nil
	switch {
	case record.unmade():
		return found{kind: recreate, record: record}, nil
	case record != nil && record.branch == "" && onDisk:
		// Detached at a path derived from a session id: only a claim makes
		// that (spares.go), and the claim's next step is what is missing. Or
		// somebody did, and what they left on it no branch would name again.
		if work, err := c.hasWork(ctx, store, path, branch, ""); err != nil || work {
			return found{kind: refuse, reason: path + " has work in it, on a detached HEAD"}, err
		}
		return found{kind: claimed, record: record}, nil
	case record != nil && record.branch != "refs/heads/"+branch:
		return found{kind: refuse, reason: path + " already exists, on " + describeBranch(record.branch)}, nil
	case record != nil && onDisk:
		return found{kind: adopt, record: record}, nil
	case record != nil:
		return found{kind: recreate, record: record}, nil
	case onDisk && isEmptyDir(path):
		return found{kind: recreate}, nil
	case onDisk:
		return found{kind: refuse, reason: path + " already exists"}, nil
	}
	return found{kind: vacant}, nil
}

// clear removes what is in the way of a fresh add: an empty directory git
// never registered, or a registration, with whatever its killed add wrote.
func (c *Client) clear(ctx context.Context, store, path string, at found) error {
	if at.record == nil {
		if err := os.Remove(path); err != nil {
			return domain.ErrWorktree.WithDetail("remove the empty %s: %v", path, err).WithCause(err)
		}
		return nil
	}
	return c.removeRecorded(ctx, store, path, at.record)
}

// removeRecorded deletes a worktree directory and git's record of it, without
// asking git to look inside. The files go first: what is left of a removal cut
// short is still registered, and so still known for what it is. The lock goes
// next, since prune keeps a locked record.
func (c *Client) removeRecorded(ctx context.Context, store, path string, record *worktreeRecord) error {
	if record.unmade() {
		c.endLeftover(ctx, path)
	}
	if err := os.RemoveAll(path); err != nil {
		return domain.ErrWorktree.WithDetail("remove %s: %v", path, err).WithCause(err)
	}
	quick := command{timeout: quickTimeout, dir: store}
	if record.locked {
		_, _ = c.run(ctx, quick, "worktree", "unlock", path)
	}
	_, err := c.run(ctx, quick, "worktree", "prune")
	return err
}

// leftoverBranch reports a branch an earlier attempt cut and then died before
// its worktree existed: it exists, is checked out nowhere, and holds nothing
// the start point does not — so resetting it to the start point loses nothing.
func (c *Client) leftoverBranch(ctx context.Context, store, branch, start string) bool {
	if !c.hasBranch(ctx, store, branch) {
		return false
	}
	quick := command{timeout: quickTimeout, dir: store}
	ref := "refs/heads/" + branch
	records, err := c.records(ctx, store)
	if err != nil {
		return false
	}
	for _, record := range records {
		if record.branch == ref {
			return false
		}
	}
	_, err = c.run(ctx, quick, "merge-base", "--is-ancestor", ref, start)
	return err == nil
}

func (c *Client) hasBranch(ctx context.Context, store, branch string) bool {
	_, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, "rev-parse", "--verify", "--quiet", "refs/heads/"+branch)
	return err == nil
}

// maxLists is how many times records asks before it takes a lost lock file for
// a failure: each is one checkout that ended in the instant git was reading.
const maxLists = 5

// records lists what git has registered for the store. Another create's
// checkout ends without the store's lock (fill), and git gives up on the whole
// list when a worktree is unlocked between seeing its lock and reading it: the
// list is asked for again.
func (c *Client) records(ctx context.Context, store string) ([]worktreeRecord, error) {
	for asked := 1; ; asked++ {
		out, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, "worktree", "list", "--porcelain")
		if err == nil {
			return parseWorktreeList(out), nil
		}
		if asked == maxLists || !lostLock(out) {
			return nil, err
		}
	}
}

// lostLock recognises git's "fatal: failed to read 'worktrees/<name>/locked':
// No such file or directory".
func lostLock(out string) bool {
	for _, line := range strings.Split(out, "\n") {
		if strings.Contains(line, "failed to read") && strings.Contains(line, "/locked'") &&
			strings.Contains(line, "No such file") {
			return true
		}
	}
	return false
}

// parseWorktreeList reads `git worktree list --porcelain`: one block per
// worktree, blank-line separated, one attribute per line.
func parseWorktreeList(out string) []worktreeRecord {
	var records []worktreeRecord
	for _, block := range strings.Split(out, "\n\n") {
		var record worktreeRecord
		for _, line := range strings.Split(block, "\n") {
			key, value, _ := strings.Cut(strings.TrimSpace(line), " ")
			switch key {
			case "worktree":
				record.path = value
			case "branch":
				record.branch = value
			}
		}
		if record.path != "" {
			records = append(records, record)
		}
	}
	return records
}

// recordAt is git's record of the worktree at path, or nil.
func (c *Client) recordAt(ctx context.Context, store, path string) (*worktreeRecord, error) {
	records, err := c.records(ctx, store)
	if err != nil {
		return nil, err
	}
	want := canonical(path)
	for i := range records {
		if canonical(records[i].path) == want {
			records[i].locked, records[i].lockReason = lockAt(store, want)
			return &records[i], nil
		}
	}
	return nil, nil
}

// lockAt reads the lock git keeps on the worktree at path, a canonical one, and
// its reason. git before 2.31 leaves it out of `worktree list`.
func lockAt(store, path string) (locked bool, reason string) {
	entries, _ := os.ReadDir(filepath.Join(store, "worktrees"))
	for _, entry := range entries {
		admin := filepath.Join(store, "worktrees", entry.Name())
		at, err := os.ReadFile(filepath.Join(admin, "gitdir")) //nolint:gosec // git's own file, in a store the runner made
		if err != nil {
			continue
		}
		worktree := filepath.Dir(strings.TrimSpace(string(at)))
		if !filepath.IsAbs(worktree) {
			worktree = filepath.Join(admin, worktree)
		}
		if canonical(worktree) != path {
			continue
		}
		why, err := os.ReadFile(filepath.Join(admin, "locked")) //nolint:gosec // as above
		return err == nil, strings.TrimSpace(string(why))
	}
	return false, ""
}

// canonical resolves symlinks in path's directory, which git has already
// done in what it reports (macOS's /var is /private/var). The last element
// is left as it is: the directory itself may be gone.
func canonical(path string) string {
	dir, base := filepath.Split(filepath.Clean(path))
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		dir = resolved
	}
	return filepath.Join(dir, base)
}

func isEmptyDir(path string) bool {
	entries, err := os.ReadDir(path)
	return err == nil && len(entries) == 0
}

func describeBranch(ref string) string {
	if ref == "" {
		return "a detached HEAD"
	}
	return strings.TrimPrefix(ref, "refs/heads/")
}
