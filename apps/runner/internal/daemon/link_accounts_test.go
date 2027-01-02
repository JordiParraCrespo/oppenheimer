package daemon

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostfake "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/jobproc"
	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"

	pairmemory "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"

	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	sessionOfA = "aaaaaaaa-1111-4111-8111-111111111111"
	sessionOfB = "bbbbbbbb-2222-4222-8222-222222222222"
)

// twoAccounts is one machine paired by two accounts: one sessions service,
// two links, each with its own view, as the daemon wires them.
type twoAccounts struct {
	svc    *sessionsapp.Service
	app    *Daemon
	a, b   *linkHandler
	sentA  *capturedLink
	sentB  *capturedLink
	mu     sync.Mutex
	errors []string
}

func newTwoAccounts(t *testing.T) *twoAccounts {
	t.Helper()
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()}, Files: fake.NewFiles(),
	})
	if err != nil {
		t.Fatal(err)
	}
	m := &twoAccounts{svc: svc, sentA: &capturedLink{}, sentB: &capturedLink{}}
	m.app = &Daemon{Deps: Deps{Homes: personsHomes{}, Sessions: svc, Paths: layout.Paths{Home: t.TempDir()}}, links: newAccountLinks(svc)}
	m.app.Conversations = conversationsOf(svc, nil)
	build := func(account string, sent *capturedLink) *linkHandler {
		logger := slog.New(slog.NewTextHandler(&errorLog{m: m}, &slog.HandlerOptions{Level: slog.LevelError}))
		h := &linkHandler{
			daemon: m.app, identity: pairdomain.Identity{HostID: "host_" + account, AccountID: account},
			logger: logger, client: sent, reporter: link.NewReporter("run-"+account, sent, logger),
			decided: map[string]bool{}, life: context.Background(), lanes: newLanes(),
		}
		h.reporter.OnlyFor(h.carries)
		t.Cleanup(func() { h.lanes.close(time.Second) })
		h.startTerminal(nil)
		h.startSessionReads()
		m.app.links.add(account, h)
		return h
	}
	m.a, m.b = build("acct_a", m.sentA), build("acct_b", m.sentB)
	svc.SetPublisher(m.app.links)
	for id, view := range map[string]*sessionsapp.AccountSessions{sessionOfA: m.a.view(), sessionOfB: m.b.view()} {
		if _, err := view.Create(context.Background(), sessionsapp.CreateInput{
			ID: id, Repo: "acme-labs/xrp-mobile", Remote: "https://github.test/acme-labs/xrp-mobile.git",
			BaseBranch: "main", Agent: sessionsdomain.AgentClaude,
		}); err != nil {
			t.Fatal(err)
		}
	}
	return m
}

// errorLog keeps every error the handlers log: the view's assertion.
type errorLog struct{ m *twoAccounts }

func (l *errorLog) Write(p []byte) (int, error) {
	l.m.mu.Lock()
	defer l.m.mu.Unlock()
	l.m.errors = append(l.m.errors, string(p))
	return len(p), nil
}

var _ io.Writer = (*errorLog)(nil)

func (c *capturedLink) all() []any {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]any(nil), c.sent...)
}

// eventsFor reports whether the link carried any event of sessionID.
func eventsFor(c *capturedLink, sessionID string) bool {
	for _, sent := range c.all() {
		if batch, ok := sent.(link.EventsAppend); ok && batch.SessionID == sessionID {
			return true
		}
	}
	return false
}

func snapshotIDs(snapshots []link.SessionSnapshot) []string {
	var out []string
	for _, s := range snapshots {
		out = append(out, s.SessionID)
	}
	return out
}

// A's hello and heartbeat carry A's sessions and none of B's. Before
// identities, a link read the whole runner: the control plane refuses a
// hello naming a session it does not know, so B's session in A's hello
// would take A's link down, and tell A's console about B's work.
func TestAnAccountsHelloAndHeartbeatCarryNoneOfAnotherAccountsSessions(t *testing.T) {
	m := newTwoAccounts(t)
	for name, snapshots := range map[string][]link.SessionSnapshot{
		"hello":     m.a.snapshots(),
		"heartbeat": m.a.heartbeatFrom(hostdomain.Facts{}).Sessions,
	} {
		ids := snapshotIDs(snapshots)
		if len(ids) != 1 || ids[0] != sessionOfA {
			t.Fatalf("A's %s carries %v, want only %s", name, ids, sessionOfA)
		}
	}
	if ids := snapshotIDs(m.b.snapshots()); len(ids) != 1 || ids[0] != sessionOfB {
		t.Fatalf("B's hello carries %v", ids)
	}
}

// A command naming B's session that arrives on A's link is refused as an
// unknown session, and B's session is untouched: the link a command
// arrives on is its account.
func TestACommandForAnotherAccountsSessionIsRefused(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		m := newTwoAccounts(t)
		m.a.Message(context.Background(), message(t, "session.stop", map[string]any{
			"commandId": "cccccccc-3333-4333-8333-333333333333", "sessionId": sessionOfB,
		}))
		m.a.Message(context.Background(), message(t, link.TypeTerminalDrive, map[string]any{
			"commandId": "dddddddd-4444-4444-8444-444444444444", "sessionId": sessionOfB, "text": "rm -rf .\n",
		}))
		time.Sleep(50 * time.Millisecond)

		if session, _ := m.svc.Get(sessionOfB); session.State == sessionsdomain.StateStopped {
			t.Fatal("A's link stopped B's session")
		}
		failed := 0
		for _, sent := range m.sentA.all() {
			if f, ok := sent.(link.CommandFailed); ok {
				failed++
				if f.Code != sessionsdomain.ErrNotFound.Code {
					t.Fatalf("refused with %s, want %s (an unknown session)", f.Code, sessionsdomain.ErrNotFound.Code)
				}
			}
		}
		if failed != 2 {
			t.Fatalf("A's link answered %d refusals, want 2", failed)
		}
		if len(m.sentB.all()) != 0 {
			t.Fatal("a command on A's link reached B's")
		}
	})
}

// A close of a session this host holds no record of is answered closed on the
// link that asked. The regression this guards: it was refused as another
// account's, and the console's row could not be deleted.
func TestACloseOfASessionThisHostForgotResolvesItsRow(t *testing.T) {
	const forgotten = "99999999-9999-4999-8999-999999999999"
	m := newTwoAccounts(t)
	m.a.credentials = newCredentialBroker(m.sentA, nil, m.svc.Get)
	m.a.Message(context.Background(), message(t, "session.close", map[string]any{
		"commandId": "eeeeeeee-5555-4555-8555-555555555555", "sessionId": forgotten,
	}))

	m.sentA.waitFor(t, "session.closed", func(sent any) bool {
		batch, ok := sent.(link.EventsAppend)
		return ok && slices.ContainsFunc(batch.Events, func(e link.Event) bool {
			return batch.SessionID == forgotten && e.Kind == "session.closed"
		})
	})
}

// What a session reports goes on its own account's link: a child started
// over the local socket takes its parent's account, so it reports on the
// parent's link and never on another.
func TestAChildReportsOnItsParentsAccountsLink(t *testing.T) {
	m := newTwoAccounts(t)
	children := sessionsapp.NewChildren(sessionsapp.ChildrenOptions{Sessions: m.svc, Terminals: fake.NewTerminals()})
	child, err := children.Delegate(context.Background(), sessionsapp.DelegateInput{
		Parent: sessionOfB, Task: "look", Agent: sessionsdomain.AgentClaude, Repo: "acme-labs/xrp-mobile",
	})
	if err != nil {
		t.Fatal(err)
	}
	if child.Owner != "acct_b" {
		t.Fatalf("child owner = %q", child.Owner)
	}
	// A child's id is the host's own, so its own events stay on the host; what
	// it reports goes through the link its account's sessions report on.
	if got := m.app.links.ofID(child.ID); got != m.b {
		t.Fatal("the child reports on another account's link")
	}
	m.app.links.Notified(sessionOfB, sessionsdomain.Notice{Text: "child done"})
	if !eventsFor(m.sentB, sessionOfB) || eventsFor(m.sentA, sessionOfB) {
		t.Fatal("the parent's note went to the wrong account's link")
	}
}

// The assertion: an event for B's session handed to A's link directly
// (a writer that bypassed the routing) is refused and logged as an error.
func TestALinkRefusesAndReportsAnotherAccountsEvent(t *testing.T) {
	m := newTwoAccounts(t)
	m.a.Notified(sessionOfB, sessionsdomain.Notice{Text: "leak"})

	if eventsFor(m.sentA, sessionOfB) {
		t.Fatal("A's reporter took an event of B's session")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.errors) == 0 || !strings.Contains(strings.Join(m.errors, ""), sessionOfB) {
		t.Fatalf("the refusal was not logged as an error: %v", m.errors)
	}
}

// The credential helper's ask is answered on the calling session's own
// account's link.
func TestACredentialIsAskedOnTheSessionsOwnLink(t *testing.T) {
	m := newTwoAccounts(t)
	if got := m.app.links.ofID(sessionOfB); got != m.b {
		t.Fatal("B's session's credentials would be asked on another link")
	}
	if got := m.app.links.ofID("ffffffff-0000-4000-8000-000000000000"); got != nil {
		t.Fatal("a session no account holds found a link")
	}
}

// One runner, two identities: the daemon dials a link for each, and
// unpairing one from this machine drops that link and leaves the other's.
func TestEachIdentityGetsItsOwnLinkAndUnpairingOneLeavesTheOther(t *testing.T) {
	t.Setenv(layout.EnvWhatsApp, "off")
	t.Setenv(layout.EnvTelegram, "off")
	home := t.TempDir()
	cp := pairmemory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	for _, account := range []string{"acct_a", "acct_b"} {
		cp.Response.AccountID, cp.Response.HostID = account, "host_"+account
		if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
			Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
		}}); err != nil {
			t.Fatal(err)
		}
	}
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()}, Files: fake.NewFiles(),
	})
	if err != nil {
		t.Fatal(err)
	}
	a := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}, Identities: identities, Pairing: identities.Primary(), Sessions: svc}, links: newAccountLinks(svc)}
	a.Conversations = conversationsOf(svc, nil)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	ctx, cancel := context.WithCancel(context.Background())
	running := map[string]*runningLink{}
	var wg sync.WaitGroup
	t.Cleanup(func() {
		cancel()
		wg.Wait()
	})

	a.syncLinks(ctx, logger, running, &wg)
	waitForLinks(t, a, "acct_a", "acct_b")
	if a.links.get("acct_a") == a.links.get("acct_b") {
		t.Fatal("two accounts share one link")
	}

	if _, err := identities.Unpair(ctx, "acct_b"); err != nil {
		t.Fatal(err)
	}
	a.syncLinks(ctx, logger, running, &wg)
	if a.links.get("acct_b") != nil {
		t.Fatal("an unpaired account's link is still up")
	}
	if a.links.get("acct_a") == nil {
		t.Fatal("unpairing B took A's link down")
	}
}

// The loop's first look waits for every account's link: what it sees change
// is reported once, and a link made after it would never hear.
func TestTheFirstLookWaitsForEveryAccountsLink(t *testing.T) {
	home := t.TempDir()
	cp := pairmemory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	for _, account := range []string{"acct_a", "acct_b"} {
		cp.Response.AccountID, cp.Response.HostID = account, "host_"+account
		if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
			Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
		}}); err != nil {
			t.Fatal(err)
		}
	}
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()},
	})
	if err != nil {
		t.Fatal(err)
	}
	synctest.Test(t, func(t *testing.T) {
		a := &Daemon{Deps: Deps{Homes: personsHomes{}, Identities: identities, Sessions: svc}, links: newAccountLinks(svc)}
		waited := make(chan struct{})
		go func() {
			defer close(waited)
			a.awaitLinks(t.Context())
		}()
		a.links.add("acct_a", &linkHandler{})
		time.Sleep(time.Second)
		select {
		case <-waited:
			t.Fatal("the first look went ahead with one account's link still to be made")
		default:
		}
		a.links.add("acct_b", &linkHandler{})
		time.Sleep(time.Second)
		select {
		case <-waited:
		default:
			t.Fatal("the first look is still waiting with every link made")
		}
	})
}

func waitForLinks(t *testing.T, a *Daemon, accounts ...string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for _, account := range accounts {
		for a.links.get(account) == nil {
			if time.Now().After(deadline) {
				t.Fatalf("no link for %s", account)
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
}

// A session an older runner made is claimed by the account its folder is
// under, or, naming none, by the one account paired here. One whose folder
// is another account's (that account removed the host, a new one paired it)
// stays in no account's view: it is never handed to the account that came
// after.
func TestClaimNeverHandsAnotherAccountsSessionToTheOnePairedNow(t *testing.T) {
	home := t.TempDir()
	cp := pairmemory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	cp.Response.AccountID, cp.Response.HostID = "acct_y", "host_y"
	if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}}); err != nil {
		t.Fatal(err)
	}
	store := &memorySessions{sessions: []sessionsdomain.Session{
		{ID: "x-worktree", Place: sessionsdomain.PlaceWorktree, AccountID: "acct_x", WorkspaceID: "w"},
		{ID: "y-worktree", Place: sessionsdomain.PlaceWorktree, AccountID: "acct_y", WorkspaceID: "w"},
		{ID: "a-folder", Place: sessionsdomain.PlaceFolder},
	}}
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()}, Store: store,
	})
	if err != nil {
		t.Fatal(err)
	}
	a := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}, Identities: identities, Sessions: svc}}

	a.claimUnowned(slog.New(slog.NewTextHandler(io.Discard, nil)))

	owners := map[string]string{}
	for _, s := range svc.List() {
		owners[s.ID] = s.Owner
	}
	if owners["x-worktree"] != "" {
		t.Fatalf("another account's session was claimed by %q", owners["x-worktree"])
	}
	if owners["y-worktree"] != "acct_y" || owners["a-folder"] != "acct_y" {
		t.Fatalf("owners = %v", owners)
	}
}

type memorySessions struct{ sessions []sessionsdomain.Session }

func (m *memorySessions) Load() ([]sessionsapp.StoredSession, error) {
	var out []sessionsapp.StoredSession
	for _, session := range m.sessions {
		out = append(out, sessionsapp.StoredSession{Session: session})
	}
	return out, nil
}

func (m *memorySessions) Save(sessions []sessionsdomain.Session) error {
	m.sessions = sessions
	return nil
}

// The cloud starts and the folder sessions an older runner made are its one
// account's, even when `runner register` migrated the identity for a second
// account before the daemon started, so the daemon's own Migrate moved
// nothing and two accounts are paired. Breaking this leaves them in no
// account: their status is never reported and their commands are refused.
func TestWhatAnOlderRunnerMadeIsClaimedByTheMigratedAccountWhoeverMigrated(t *testing.T) {
	home := t.TempDir()
	cp := pairmemory.New()
	legacy := pairapp.New(pairapp.Options{Store: pairfile.New(home), ControlPlane: cp, Signer: pairtoken.New()})
	cp.Response.AccountID, cp.Response.HostID = "acct_a", "host_a"
	if _, err := legacy.Register(context.Background(), pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}); err != nil {
		t.Fatal(err)
	}
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}}}
	if err := sessions.NewCloudLedger(app.Paths.State()).Record("s-old", "", "codex", sessionsdomain.CloudStarted{ID: "task_1"}, time.Now()); err != nil {
		t.Fatal(err)
	}
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	// `runner register` for a second account migrates first.
	cp.Response.AccountID, cp.Response.HostID = "acct_b", "host_b"
	if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}}); err != nil {
		t.Fatal(err)
	}
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()},
		Store: &memorySessions{sessions: []sessionsdomain.Session{{ID: "a-folder", Place: sessionsdomain.PlaceFolder}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	app.Identities, app.Sessions = identities, svc

	app.claimUnowned(slog.New(slog.NewTextHandler(io.Discard, nil)))

	if owner, _ := sessions.NewCloudLedger(app.Paths.State()).Owner("s-old"); owner != "acct_a" {
		t.Fatalf("the older runner's cloud start is owned by %q, want the migrated account", owner)
	}
	if session, err := svc.Get("a-folder"); err != nil || session.Owner != "acct_a" {
		t.Fatalf("the older runner's folder session is owned by %q (%v), want the migrated account", session.Owner, err)
	}
}

// A link the control plane revoked is still ending its account's sessions,
// and retries until that succeeds: the identity sync lets it finish rather
// than cancelling it halfway.
func TestTheIdentitySyncLetsARevokedLinkFinishItsCleanup(t *testing.T) {
	home := t.TempDir()
	cp := pairmemory.New()
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	cp.Response.AccountID, cp.Response.HostID = "acct_a", "host_a"
	if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}}); err != nil {
		t.Fatal(err)
	}
	pairing, err := identities.For("acct_a")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pairing.MarkRevoked(); err != nil {
		t.Fatal(err)
	}
	identity, _ := pairing.Identity()
	a := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}, Identities: identities}}
	cancelled := false
	r := &runningLink{
		cancel: func() { cancelled = true }, hostID: identity.HostID, key: identity.PublicKey,
		primary: true, finished: make(chan struct{}),
	}
	running := map[string]*runningLink{"acct_a": r}
	var wg sync.WaitGroup

	a.syncLinks(context.Background(), slog.New(slog.NewTextHandler(io.Discard, nil)), running, &wg)
	if cancelled || running["acct_a"] == nil {
		t.Fatal("the sync cancelled a revoked link still cleaning up")
	}
	close(r.finished)
	a.syncLinks(context.Background(), slog.New(slog.NewTextHandler(io.Discard, nil)), running, &wg)
	if cancelled || running["acct_a"] != nil {
		t.Fatalf("a revoked link that finished was not let go (cancelled %v)", cancelled)
	}
}

// The creator the control plane names on `session.create` signs the
// session's commits; a create that names none leaves the machine's git.
func TestACreateCarriesItsGitAuthorToTheSession(t *testing.T) {
	base := link.SessionCreate{
		SessionID: sessionOfA, Agent: "claude-code", SessionSlug: "bold-otter", WorkspaceID: "w",
		Branch: "oppenheimer/x", Checkouts: []link.Checkout{{CheckoutID: "c-1", RepositoryFullName: "acme/xrp", BaseBranch: "main", DirectoryName: "xrp"}},
	}
	named := base
	named.GitAuthor = &link.SessionCreateGitAuthor{Name: "B Person", Email: "b@example.com"}
	in, err := createInput(named, "acct_b")
	if err != nil || in.GitAuthor != (sessionsdomain.GitAuthor{Name: "B Person", Email: "b@example.com"}) {
		t.Fatalf("git author = %+v (%v)", in.GitAuthor, err)
	}
	in, err = createInput(base, "acct_b")
	if err != nil || in.GitAuthor != (sessionsdomain.GitAuthor{}) {
		t.Fatalf("a create naming no author set %+v (%v)", in.GitAuthor, err)
	}
}

// A channel folder an older runner kept, with no owner file yet, is the
// migrated account's: once that account is unpaired, the account that is now
// first gets a folder of its own, never the old bot's token or the old
// device. Breaking this publishes one account's Telegram or WhatsApp through
// another's link.
func TestALegacyChannelFolderStaysTheMigratedAccounts(t *testing.T) {
	home := t.TempDir()
	cp := pairmemory.New()
	legacy := pairapp.New(pairapp.Options{Store: pairfile.New(home), ControlPlane: cp, Signer: pairtoken.New()})
	cp.Response.AccountID, cp.Response.HostID = "acct_a", "host_a"
	if _, err := legacy.Register(context.Background(), pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}); err != nil {
		t.Fatal(err)
	}
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	cp.Response.AccountID, cp.Response.HostID = "acct_b", "host_b"
	if _, err := identities.Register(context.Background(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: "http://127.0.0.1:1", Name: "mac",
	}}); err != nil {
		t.Fatal(err)
	}
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: home}, Identities: identities}}
	shared := app.Paths.Telegram()
	if err := os.MkdirAll(shared, 0o700); err != nil {
		t.Fatal(err)
	}
	if owner, _, ok := LegacyChannelOwner(identities, shared); !ok || owner != "acct_a" {
		t.Fatal("unpairing the migrated account would leave its old channel folder behind")
	}
	if _, err := identities.Unpair(context.Background(), "acct_a"); err != nil {
		t.Fatal(err)
	}

	h := &linkHandler{daemon: app, identity: pairdomain.Identity{HostID: "host_b", AccountID: "acct_b"}, primary: true,
		logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
	if got := h.channelDir(shared, "telegram"); got == shared {
		t.Fatal("the account now first took the migrated account's channel folder")
	}
}

// An agent's child is asked of the control plane on the link of its parent's
// account, so the child is that account's session. Breaking this asks A's
// control plane for a child of B's session.
func TestAChildIsAskedOnItsParentsAccountsLink(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		m := newTwoAccounts(t)
		m.a.spawns, m.b.spawns = newSpawnBroker(m.sentA), newSpawnBroker(m.sentB)
		ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
		defer cancel()
		_, _ = m.app.links.Spawn(ctx, sessionsapp.SpawnAsk{Parent: sessionOfB, Task: "look"})
		asked := func(c *capturedLink) bool {
			for _, sent := range c.all() {
				if spawn, ok := sent.(link.SessionSpawn); ok && spawn.ParentSessionID == sessionOfB {
					return true
				}
			}
			return false
		}
		if !asked(m.sentB) || asked(m.sentA) {
			t.Fatalf("the spawn went out on the wrong link (B %v, A %v)", asked(m.sentB), asked(m.sentA))
		}
		if _, err := m.app.links.Spawn(context.Background(), sessionsapp.SpawnAsk{Parent: "eeeeeeee-5555-4555-8555-555555555555"}); !errors.Is(err, sessionsapp.ErrSpawnUnanswered) {
			t.Fatalf("a parent no account holds was asked on a link: %v", err)
		}
	})
}

// What breaks this: the host's route given no account, or one for every link, so
// a bot's job is told to the other account.
func TestABotsJobIsToldOnItsOwnAccountsLink(t *testing.T) {
	m := newTwoAccounts(t)
	state := t.TempDir()
	jobs := filepath.Join(state, "juno", "jobs")
	if err := os.MkdirAll(jobs, 0o700); err != nil {
		t.Fatal(err)
	}
	ended := time.Now()
	raw, err := json.Marshal(hostdomain.BotJob{
		ID: "j0123456789ab", Home: "juno", Account: "acct_a", Bot: "bot", Name: "report", Command: []string{"true"},
		State: hostdomain.BotJobSucceeded, StartedAt: ended, EndedAt: &ended, Reported: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(jobs, "j0123456789ab.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	m.app.Host = hostapp.New(hostapp.Options{Prober: hostfake.New(), BotState: state, BotJobs: jobproc.Processes{}})
	isEnd := func(sent any) bool { _, ok := sent.(link.BotJobEnded); return ok }
	for _, h := range []*linkHandler{m.b, m.a} {
		h.startHost()
		h.Connected(context.Background(), 1)
	}

	m.sentA.waitFor(t, "bot.job.ended", isEnd)
	time.Sleep(50 * time.Millisecond)
	if slices.ContainsFunc(m.sentB.all(), isEnd) {
		t.Fatal("the other account was told of the job")
	}
}
