package git

import (
	"context"
	"maps"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

// storeOf finds a repository's store. Under its own name first, when that
// store records this repository's GitHub id (or records none, as a store the
// CLI made does not); else, among the workspace's stores, the one that records
// the id — a repository renamed on GitHub keeps the store it already has.
// Neither found, it is the path a new store is made at: the repository's own
// name, or, when another repository's store already holds that name (it was
// renamed away and this one took its old name), the name with the id after it.
func (c *Client) storeOf(repo domain.Repository) string {
	named := c.layout.Store(repo)
	if repo.GithubID == 0 {
		return named
	}
	want := strconv.FormatInt(repo.GithubID, 10)
	if whole(named) {
		if id := c.repoIDOf(named); id == "" || id == want {
			return named
		}
	}
	repos := c.layout.Repos(repo.Tenant)
	if entries, err := os.ReadDir(repos); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() || !strings.HasSuffix(entry.Name(), ".git") || strings.HasPrefix(entry.Name(), ".") {
				continue
			}
			store := filepath.Join(repos, entry.Name())
			if store != named && c.repoIDOf(store) == want {
				return store
			}
		}
	}
	if !whole(named) {
		return named
	}
	return strings.TrimSuffix(named, ".git") + "-" + want + ".git"
}

// repoIDOf is the GitHub id a store records, empty when it records none.
func (c *Client) repoIDOf(store string) string {
	out, err := c.run(context.Background(), command{timeout: quickTimeout},
		"config", "--file", filepath.Join(store, "config"), "--get", repoIDKey)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(out)
}

// originOf is the URL a store fetches from, empty when it records none.
func (c *Client) originOf(store string) string {
	out, err := c.run(context.Background(), command{timeout: quickTimeout},
		"config", "--file", filepath.Join(store, "config"), "--get", "remote.origin.url")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(out)
}

// whole reports a store that is all there. A store is made beside its place
// and renamed into it once its first fetch has landed, so a store with a
// HEAD is never half a download.
func whole(store string) bool {
	_, err := os.Stat(filepath.Join(store, "HEAD"))
	return err == nil
}

// Has implements app.Worktrees.
func (c *Client) Has(repo domain.Repository) bool {
	if repo.Validate() != nil {
		return false
	}
	return whole(c.storeOf(repo))
}

// Ensure makes sure the repository's store exists and that ref is fresh in
// it; an empty ref fetches every branch. The first call makes the store;
// later ones fetch. The store is bare and blobless: a
// file's contents arrive when a checkout or a command first reads them,
// through the same credential helper. A first fetch is shallow at ref and the
// history follows in the background (deepen).
//
// Ensure runs for a create, a person asking for a session on the repository,
// so an empty one (GitHub's "no README": no ref at all) gets its first
// commit on ref (seed) and is fetched again. A repository with branches that
// are not ref keeps git's error: the base was mistyped, and making it there
// would hide that.
func (c *Client) Ensure(ctx context.Context, repo domain.Repository, remote, ref string) error {
	err := c.ensure(ctx, repo, remote, ref)
	if err == nil || ref == "" || !strings.Contains(err.Error(), "couldn't find remote ref") {
		return err
	}
	url := remote
	if url == "" {
		url = c.originOf(c.storeOf(repo))
	}
	if url == "" || !c.remoteEmpty(ctx, repo.FullName, url) {
		return err
	}
	seedErr := c.seed(ctx, repo.FullName, url, ref)
	// Another host seeding the same repository at the same moment wins the
	// push and this fetch finds its commit; only when the fetch still finds
	// nothing is the seed's own failure the reason.
	if err := c.ensure(ctx, repo, remote, ref); err != nil {
		if seedErr != nil {
			return seedErr
		}
		return err
	}
	return nil
}

// ensure makes the store and fetches ref, as Ensure describes, for every
// caller: a prepare as well as a create.
func (c *Client) ensure(ctx context.Context, repo domain.Repository, remote, ref string) error {
	if err := repo.Validate(); err != nil {
		return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
	}
	if ref != "" {
		if err := domain.ValidateBranch(ref); err != nil {
			return domain.ErrWorktree.WithDetail("%v", err).WithCause(err)
		}
	}
	store, asked := c.storeOf(repo), time.Now()
	release, err := c.lock(ctx, store)
	if err != nil {
		return err
	}
	defer release()
	if whole(store) {
		// The store may have been made under the repository's old name, or
		// from another remote: what is fetched is what the caller names now.
		// Written only when it differs: a deepen may be fetching into this
		// store in the background, holding its config lock, and a second
		// session on the same repository must not fail on a no-op write.
		if remote != "" && c.originOf(store) != remote {
			// A deepen holds the config lock for as long as it fetches, so a
			// write that has to happen waits for it to land.
			if err := c.awaitDeepen(ctx, store); err != nil {
				return err
			}
			// Whatever was fetched is the other remote's from here on.
			c.mu.Lock()
			maps.DeleteFunc(c.fetched, func(key storeRef, _ time.Time) bool { return key.store == store })
			c.mu.Unlock()
			if _, err := c.run(ctx, command{timeout: quickTimeout, dir: store}, "remote", "set-url", "origin", remote); err != nil {
				return err
			}
		}
		if c.isDeepening(store) {
			// A deepen is fetching every branch right now, from a clone made
			// moments ago: a ref the clone brought is current, and a second
			// fetch beside the deepen would contend for the same refs.
			if ref == "" || c.hasRemoteBranch(ctx, store, ref) {
				return nil
			}
			if err := c.awaitDeepen(ctx, store); err != nil {
				return err
			}
		}
		// Sessions started together each wait here for the one before. A fetch
		// that began after this one was asked for brought all it would.
		key, began := storeRef{store: store, ref: ref}, time.Now()
		c.mu.Lock()
		last := c.fetched[key]
		c.mu.Unlock()
		if !last.Before(asked) {
			return nil
		}
		if err := c.fetch(ctx, repo.FullName, store, ref); err != nil {
			return err
		}
		c.mu.Lock()
		c.fetched[key] = began
		c.mu.Unlock()
		// A shallow store whose deepen was cut short (a runner restart)
		// gets its history now.
		c.deepen(ctx, repo.FullName, store)
		return nil
	}
	if remote == "" {
		return domain.ErrWorktree.WithDetail(
			"%s has never been fetched on this host and no remote was given", repo.FullName)
	}
	parent := filepath.Dir(store)
	if err := os.MkdirAll(parent, 0o700); err != nil {
		return domain.ErrWorktree.WithDetail("create %s: %v", parent, err).WithCause(err)
	}
	// A store directory with no HEAD is not one this runner finished. Empty,
	// it is nothing and goes; with anything in it, it is not ours to delete.
	if err := os.Remove(store); err != nil && !os.IsNotExist(err) {
		return domain.ErrWorktree.WithDetail(
			"%s exists but is not a store of %s; move it aside and start the session again", store, repo.FullName)
	}
	sweepPartials(parent)

	partial, err := os.MkdirTemp(parent, partialPrefix)
	if err != nil {
		return domain.ErrWorktree.WithDetail("create a directory to fetch into: %v", err).WithCause(err)
	}
	if err := c.makeStore(ctx, repo, remote, ref, partial); err != nil {
		_ = os.RemoveAll(partial)
		return err
	}
	if err := os.Rename(partial, store); err != nil {
		_ = os.RemoveAll(partial)
		return domain.ErrWorktree.WithDetail("move the store into %s: %v", store, err).WithCause(err)
	}
	c.deepen(ctx, repo.FullName, store)
	return nil
}

// makeStore makes a bare store at dir and fetches ref into it. Bare, so that
// nobody's `git status` in it sees a checkout and no editor walks into one;
// its branches are origin's, as a clone's would be, under
// refs/remotes/origin.
//
// Shallow first: the base's one commit with its files is what a worktree
// needs, and on a large repository it is a third of the time a blobless clone
// of the whole history takes. The history follows in the background
// (deepen), leaving the store blobless as it always was.
func (c *Client) makeStore(ctx context.Context, repo domain.Repository, remote, ref, dir string) error {
	quick := command{timeout: quickTimeout, dir: dir}
	if _, err := c.run(ctx, command{timeout: quickTimeout}, "init", "--bare", "--quiet", dir); err != nil {
		return err
	}
	// `remote add` writes the refspec every branch is fetched by, which is
	// what a bare `git fetch` in the session's shell uses afterwards.
	if _, err := c.run(ctx, quick, "remote", "add", "origin", remote); err != nil {
		return err
	}
	if repo.GithubID != 0 {
		if _, err := c.run(ctx, quick, "config", repoIDKey, strconv.FormatInt(repo.GithubID, 10)); err != nil {
			return err
		}
	}
	args := append(append([]string{}, noMaintenance...), "fetch", "--depth=1", "--no-tags", "origin")
	if ref != "" {
		args = append(args, "+refs/heads/"+ref+":refs/remotes/origin/"+ref)
	}
	if _, err := c.run(ctx, command{timeout: fetchTimeout, dir: dir, repo: repo.FullName}, args...); err != nil {
		return err
	}
	return c.markPromisor(ctx, dir)
}

// promisorKeys is what a blobless clone records about origin: the blobs of
// older commits stay on the remote until something reads them.
var promisorKeys = [][2]string{
	{"remote.origin.promisor", "true"},
	{"remote.origin.partialclonefilter", "blob:none"},
}

// markPromisor records origin as a blobless clone's promisor in store, the
// keys deepen needs before it fetches. makeStore writes them before the
// store is renamed into place, while nothing else can open it: a store in
// use shares its config file with every session's worktree, and a write
// beside a `git config` typed in one of them fails one of the two on the
// config's lock. A key already set is not written again, so a store marked
// once is never written to here.
func (c *Client) markPromisor(ctx context.Context, store string) error {
	quick := command{timeout: quickTimeout, dir: store}
	for _, kv := range promisorKeys {
		out, err := c.run(ctx, quick, "config", "--get", kv[0])
		if err == nil && strings.TrimSpace(out) == kv[1] {
			continue
		}
		if _, err := c.run(ctx, quick, "config", kv[0], kv[1]); err != nil {
			return err
		}
	}
	return nil
}

// deepen fetches, in the background, the history a shallow store was made
// without: every branch's commits and trees, the blobs left to arrive when
// read, as a blobless clone would have had them. It takes no lock, so creates
// go on beside it; Ensure leaves the fetching to it while it runs. ctx's
// session rides along for the token; its end does not.
func (c *Client) deepen(ctx context.Context, repo, store string) {
	if _, err := os.Stat(filepath.Join(store, "shallow")); err != nil {
		return
	}
	c.mu.Lock()
	if _, running := c.deepening[store]; running {
		c.mu.Unlock()
		return
	}
	landed := make(chan struct{})
	c.deepening[store] = landed
	c.mu.Unlock()

	c.warming.Add(1)
	crash.Go("fetching a repository's history", func() {
		defer c.warming.Done()
		defer func() {
			c.mu.Lock()
			delete(c.deepening, store)
			c.mu.Unlock()
			close(landed)
		}()
		// Another runner process deepening the same store is already doing
		// this one's work.
		release, ok, err := filelock.TryAcquire(lockPath(store, "deepen"))
		if err != nil || !ok {
			return
		}
		defer release()
		ctx := context.WithoutCancel(ctx)
		// makeStore marked the store already; one an older runner made
		// shallow is marked here, once.
		if err := c.markPromisor(ctx, store); err != nil {
			return
		}
		args := append(append([]string{}, noMaintenance...), "fetch", "--unshallow", "--filter=blob:none", "origin")
		_, _ = c.run(ctx, command{timeout: fetchTimeout, dir: store, repo: repo}, args...)
	})
}

// deepeningOf is the channel a running deepen of store closes, or nil.
func (c *Client) deepeningOf(store string) chan struct{} {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.deepening[store]
}

// isDeepening reports a deepen of store running here or in another runner
// process, which holds the store's deepen lock while it fetches.
func (c *Client) isDeepening(store string) bool {
	return c.deepeningOf(store) != nil || filelock.Held(lockPath(store, "deepen"))
}

// awaitDeepen waits for a running deepen of store to land, here or in
// another runner process, and returns at once when none is running. The
// deepen never takes the store lock, so a caller holding it may wait; it
// returns ctx's error if ctx ends first.
func (c *Client) awaitDeepen(ctx context.Context, store string) error {
	if landed := c.deepeningOf(store); landed != nil {
		select {
		case <-landed:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	if err := filelock.Wait(ctx, lockPath(store, "deepen")); err != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	// A lock file that cannot be opened is no deepen to wait for.
	return nil
}

// hasRemoteBranch reports origin/<branch> in store.
func (c *Client) hasRemoteBranch(ctx context.Context, store, branch string) bool {
	_, err := c.run(ctx, command{timeout: quickTimeout, dir: store},
		"rev-parse", "--verify", "--quiet", "refs/remotes/origin/"+branch)
	return err == nil
}

// PrepareRepository gets repo ready for a create that has not been asked for
// yet: its store made or base fetched, and a spare worktree at base made and
// checked out. It returns once those are done and a first clone's history
// has landed, so the caller's context (the token its git rides on) is live for
// all of it; a create takes the spare as soon as it is ready. A spare already
// there, or being made, is kept.
//
// An empty repository is left empty: a prepare runs while a person is still
// choosing, and a commit pushed to their repository for a session they then
// cancel is one they never asked for. The create that follows seeds it.
func (c *Client) PrepareRepository(ctx context.Context, repo domain.Repository, remote, base string) error {
	if err := c.ensure(ctx, repo, remote, base); err != nil {
		return err
	}
	store := c.storeOf(repo)
	if s := c.warm(ctx, store, base); s != nil {
		select {
		case <-s.done:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	// The history a shallow clone left out is fetched under this context's
	// identity too: the caller's token must outlive it. A create meanwhile
	// takes the spare and goes on without it.
	return c.awaitDeepen(ctx, store)
}

// noMaintenance keeps git from packing or gc-ing the store on the back of a
// session's clone or fetch: that work is git's to do some other time, not while a
// person waits for a terminal.
var noMaintenance = []string{"-c", "maintenance.auto=false", "-c", "gc.auto=0"}

// fetch is the one fetch a create waits on: the ref its worktree is made from,
// or every branch when it names none.
func (c *Client) fetch(ctx context.Context, repo, store, ref string) error {
	args := append(append([]string{}, noMaintenance...), "fetch", "--no-tags", "origin")
	if ref == "" {
		args = append(args, "--prune")
	} else {
		args = append(args, "+refs/heads/"+ref+":refs/remotes/origin/"+ref)
	}
	_, err := c.run(ctx, command{timeout: fetchTimeout, dir: store, repo: repo}, args...)
	return err
}

// sweepPartials removes stores in the making that nothing is still writing:
// ones older than the longest a fetch may take, left by a runner that was
// killed half-way. A younger one may belong to another process fetching the
// same repository, and is left alone.
func sweepPartials(parent string) {
	entries, err := os.ReadDir(parent)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() || !strings.HasPrefix(entry.Name(), partialPrefix) {
			continue
		}
		info, err := entry.Info()
		if err != nil || time.Since(info.ModTime()) < 2*fetchTimeout {
			continue
		}
		_ = os.RemoveAll(filepath.Join(parent, entry.Name()))
	}
}
