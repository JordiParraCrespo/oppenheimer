// Package git keeps the work folder's stores and the worktrees cut from them:
// one bare store per repository and workspace, one worktree per
// session, in the session's own folder.
//
//	<work folder>/<account>/<workspace>/repos/<owner>--<repo>.git        the bare store, never edited
//	<work folder>/<account>/<workspace>/repos/.spares/<owner>--<repo>    the next create's worktree
//	<work folder>/<account>/<workspace>/sessions/<slug>/<directory>      one per session
//
// A store records the GitHub id of the repository it caches
// (`oppenheimer.repo-id`), so a repository renamed on GitHub is found under
// the name its store was made with.
//
// Credentials never reach this package: git asks the runner's credential
// helper over the local socket when it needs one, so nothing is written to
// disk and nothing is passed on a command line. What this package does pass
// is the session a fetch or push is for, in the helper's environment, since
// that is how the helper says whose token it wants; it rides the context
// (domain.WithSession), so no port carries an adapter's environment.
package git

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

var _ app.Worktrees = (*Client)(nil)

// Timeouts: a clone of a large repository is slow, a status is not.
const (
	fetchTimeout = 10 * time.Minute
	quickTimeout = 60 * time.Second
	// removeTimeout bounds `worktree remove`, which deletes every file in the
	// checkout: tens of thousands with node_modules, well past a minute on a
	// slow disk. Killed partway, it leaves the session's delete refused.
	removeTimeout = 10 * time.Minute
	// waitDelay bounds how long a killed git's output is waited on.
	waitDelay = 5 * time.Second
	// endGrace is how long a cancelled git has to clean up after itself: less
	// than a daemon that is stopping waits for its commands.
	endGrace = 3 * time.Second
)

// maxCheckouts is how many worktrees' files are written at once: each checkout
// already has a worker per core. A clone or a fetch is not counted, or a few
// slow ones would hold up a session on a repository that is already here.
const maxCheckouts = 4

// SessionEnv is the variable the credential helper reads to say which
// session it is asking for. A tmux session carries it in its environment; a
// git command this package runs on a session's behalf carries it here.
const SessionEnv = "OPPENHEIMER_SESSION"

// partialPrefix names a store being made, beside the store it will become.
// A first fetch lands under this name and is renamed into place only once it
// is whole, so a download cut short never leaves a store that looks usable.
const partialPrefix = ".partial-"

// repoIDKey is the store's config entry naming the GitHub repository it
// caches, by id.
const repoIDKey = "oppenheimer.repo-id"

// Client runs git.
type Client struct {
	layout domain.Layout
	binary string
	// credentialHelper, when set, is the command git calls for a password.
	// It is the runner's own `credential-helper` subcommand.
	credentialHelper string
	logger           *slog.Logger

	// stores serialises the work on one store, keyed by its path. Creates run
	// side by side, and two sessions on a repository this host has never
	// seen would otherwise both download it, or cut worktrees while the
	// other is fetching.
	mu sync.Mutex
	// Each is a mutex whose holder has put the token in, so that a wait for it
	// ends with its context.
	stores map[string]chan struct{}

	// prewarm keeps a spare worktree per store (spares.go), held in spares
	// under mu and keyed by the store's path; warming counts the ones being
	// made.
	prewarm bool
	spares  map[string]*spare
	warming sync.WaitGroup

	// deepening holds, under mu, the stores fetched shallow whose history is
	// still being fetched (deepen), by path; the channel closes when it lands.
	deepening map[string]chan struct{}

	// fetched is, under mu, when the last fetch of each ref that worked began.
	fetched map[storeRef]time.Time

	// checkouts holds a token for each checkout writing files (turn).
	checkouts chan struct{}
}

type storeRef struct{ store, ref string }

// Options configure the client.
type Options struct {
	Layout           domain.Layout
	Binary           string
	CredentialHelper string
	// Spares keeps one worktree per store checked out ahead of the next
	// create.
	Spares bool
	// Logger hears of a person's hook that failed; nil is the default one.
	Logger *slog.Logger
}

// New builds the client.
func New(opts Options) *Client {
	binary := opts.Binary
	if binary == "" {
		binary = "git"
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Client{
		logger: logger,
		layout: opts.Layout, binary: binary, credentialHelper: opts.CredentialHelper,
		stores: map[string]chan struct{}{}, prewarm: opts.Spares, spares: map[string]*spare{},
		deepening: map[string]chan struct{}{}, fetched: map[storeRef]time.Time{},
		checkouts: make(chan struct{}, maxCheckouts),
	}
}

// lock serialises the work on store: inside this process, and across every
// runner process on the host through a file beside the store. It returns the
// release, or ctx's error when ctx ends while another holds it.
func (c *Client) lock(ctx context.Context, store string) (func(), error) {
	c.mu.Lock()
	m, ok := c.stores[store]
	if !ok {
		m = make(chan struct{}, 1)
		c.stores[store] = m
	}
	c.mu.Unlock()
	waited := func(err error) error {
		return domain.ErrWorktree.WithDetail("wait for %s: %v", store, err).WithCause(err)
	}
	select {
	case m <- struct{}{}:
	case <-ctx.Done():
		return nil, waited(ctx.Err())
	}
	held, err := filelock.Acquire(ctx, lockPath(store, "store"))
	if err != nil {
		<-m
		return nil, waited(err)
	}
	return func() {
		held()
		<-m
	}, nil
}
