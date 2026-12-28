package git

// Spare worktrees: each store keeps one worktree checked out ahead of the
// next create, so a create moves it into the session's folder and checks out
// only what changed since, instead of writing the whole tree while a person
// waits.
//
//	<workspace>/repos/.spares/<owner>--<repo>   detached at the base it was made from
//
// A spare is made after a create lands, outside that create's time, and is
// replaced after every create that takes it. It lives beside the stores, not
// among the sessions, so it is never a session's folder.

import (
	"context"
	"os"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

type spare struct {
	path string
	// ready is set once the checkout has finished; a spare still being
	// made is waited for (awaitSpare), not added beside.
	ready bool
	// done closes when the making ends, ready or not. A spare found on disk
	// rather than made here has none.
	done chan struct{}
	// wanted is set by the create that waits for it: one spare serves one
	// create, and the others are sooner done with a worktree of their own.
	wanted bool
}

// awaitSpare waits, before a create takes the store's lock, for a spare that
// is being made: it is already writing the files a plain add would write
// again beside it, and making it takes that lock for a moment. A context that
// ends first leaves the create to what is there.
func (c *Client) awaitSpare(ctx context.Context, store string) {
	c.mu.Lock()
	s := c.spares[store]
	wait := s != nil && s.done != nil && !s.wanted
	if wait {
		s.wanted = true
	}
	c.mu.Unlock()
	if !wait {
		return
	}
	select {
	case <-s.done:
	case <-ctx.Done():
	}
}

func (c *Client) sparePath(store string) string {
	return c.layout.Spare(store)
}

// fromSpare makes the worktree out of store's spare, and reports false, with
// nothing left at its path, when there is no spare ready or it could not be
// used: the worktree is then made the ordinary way.
func (c *Client) fromSpare(ctx context.Context, store string, want wanted) (bool, error) {
	checkout, err := c.claim(ctx, store, want)
	if err != nil || checkout == nil {
		return false, err
	}
	err = c.fill(ctx, store, want.path, checkout)
	if err != nil && ctx.Err() != nil {
		return false, err
	}
	return err == nil, nil
}

// claim moves store's spare to where the worktree is wanted and answers the
// checkout that puts it on its branch, nil when no spare was taken. Something
// already at the path is register's to judge.
func (c *Client) claim(ctx context.Context, store string, want wanted) ([]string, error) {
	release, err := c.lock(ctx, store)
	if err != nil {
		return nil, err
	}
	defer release()
	if at, err := c.inspect(ctx, store, want.path, want.branch); err != nil || at.kind != vacant {
		return nil, err
	}
	c.mu.Lock()
	s := c.spares[store]
	switch {
	case s == nil:
		// None made by this process; one an earlier runner finished is on
		// disk, and as good.
		s = &spare{path: c.sparePath(store)}
	case !s.ready:
		c.mu.Unlock()
		return nil, nil
	default:
		delete(c.spares, store)
	}
	c.mu.Unlock()
	// Another runner process may have taken the spare this one made, and be
	// checking a new one out at the same path right now, outside the store's
	// lock: what is on disk decides, not what this process remembers.
	if !c.finished(ctx, store, s.path) {
		return nil, nil
	}
	if err := os.MkdirAll(filepath.Dir(want.path), 0o700); err != nil {
		return nil, domain.ErrWorktree.WithDetail("create %s: %v", filepath.Dir(want.path), err).WithCause(err)
	}

	// Locked from before it moves until it is whole (fill), so that a claim cut
	// short anywhere is known for one (unmade). These steps are not cut: between
	// git's rename and its record of it, nobody can find the worktree again.
	quick, whole := command{timeout: quickTimeout, dir: store}, context.WithoutCancel(ctx)
	if _, err := c.run(whole, quick, "worktree", "lock", "--reason", lockClaiming, s.path); err != nil {
		c.discard(ctx, store, s.path)
		return nil, nil
	}
	if _, err := c.run(whole, quick, "worktree", "move", "--force", "--force", s.path, want.path); err != nil {
		c.discard(ctx, store, s.path)
		return nil, nil
	}
	return c.cutBranch(ctx, store, want), nil
}

// cutBranch is the checkout that puts a worktree detached somewhere (a spare
// moved into place, or one a claim cut short left there) on the session's new
// branch. Only the files that differ are written.
func (c *Client) cutBranch(ctx context.Context, store string, want wanted) []string {
	// A leftover goes now, under the store's lock: -B later would take the
	// branch from another session's worktree that cut it meanwhile.
	if c.leftoverBranch(ctx, store, want.branch, want.start) {
		_, _ = c.run(ctx, command{timeout: quickTimeout, dir: store}, "update-ref", "-d", "refs/heads/"+want.branch)
	}
	// --no-track for the reason register gives.
	return []string{"checkout", "--quiet", "--no-track", "-b", want.branch, want.start}
}

// discard removes a worktree the runner made and no session holds.
func (c *Client) discard(ctx context.Context, store, path string) {
	_, _ = c.run(ctx, command{timeout: quickTimeout, dir: store}, "worktree", "remove", "--force", "--force", path)
}

// warm makes store a new spare at base, in the background, unless it has one
// or spares are off, and returns the spare being made or already held (nil
// when spares are off). ctx's values ride along (the session a lazy blob
// fetch asks a token for); its end does not, since the create is already over.
func (c *Client) warm(ctx context.Context, store, base string) *spare {
	if !c.prewarm {
		return nil
	}
	c.mu.Lock()
	if s, ok := c.spares[store]; ok {
		c.mu.Unlock()
		return s
	}
	s := &spare{path: c.sparePath(store), done: make(chan struct{})}
	c.spares[store] = s
	c.mu.Unlock()

	c.warming.Add(1)
	crash.Go("making a spare checkout", func() {
		defer c.warming.Done()
		defer close(s.done)
		var err error
		if bug := crash.Contain("making a spare checkout", func() { err = c.prepare(context.WithoutCancel(ctx), store, base, s.path) }); bug != nil {
			err = bug
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		if err != nil {
			if c.spares[store] == s {
				delete(c.spares, store)
			}
			return
		}
		s.ready = true
	})
	return s
}

// prepare leaves a clean worktree at path, detached at base. A clean one an
// earlier runner left there is kept as it is; anything else the store has
// registered there is removed first; something the store does not know is
// left alone, and no spare is made.
func (c *Client) prepare(ctx context.Context, store, base, path string) error {
	release, err := c.lock(ctx, store)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		release()
		return domain.ErrWorktree.WithDetail("create %s: %v", filepath.Dir(path), err).WithCause(err)
	}
	if _, err := os.Stat(path); err == nil {
		if c.finished(ctx, store, path) {
			release()
			return nil
		}
		// Only what the store has registered there is the runner's.
		if record, err := c.recordAt(ctx, store, path); err != nil || record == nil {
			release()
			return domain.ErrWorktree.WithDetail("%s is in the way of the spare worktree", path)
		}
		c.discard(ctx, store, path)
	}
	_, err = c.run(ctx, command{timeout: quickTimeout, dir: store},
		"worktree", "add", "--detach", "--no-checkout", path, startPoint(base))
	release()
	if err != nil {
		return err
	}
	// The checkout runs without the store's lock: it writes only the
	// spare's own index and files, and a create for another session must not
	// wait behind it.
	done, err := c.turn(ctx)
	if err != nil {
		return err
	}
	_, err = c.run(ctx, command{timeout: fetchTimeout, dir: path}, "reset", "--hard", "--quiet")
	done()
	if err != nil {
		c.discard(ctx, store, path)
		return err
	}
	return nil
}

// finished reports a spare at path whose making completed: registered with
// the store, detached, and clean. One whose checkout was cut short is not.
func (c *Client) finished(ctx context.Context, store, path string) bool {
	if _, err := os.Stat(path); err != nil {
		return false
	}
	record, err := c.recordAt(ctx, store, path)
	if err != nil || record == nil || record.branch != "" {
		return false
	}
	// A checkout cut short shows as tracked files missing; what else was
	// written there is carried along, as it would be by any checkout.
	out, err := c.run(ctx, command{timeout: quickTimeout, dir: path}, "status", "--porcelain", "--untracked-files=no")
	return err == nil && out == ""
}

// Wait returns once no spare is being made and no shallow store is being
// deepened, for a process about to exit (a one-shot `runner sessions create`)
// or a test about to remove the directories they write into.
func (c *Client) Wait() { c.warming.Wait() }
