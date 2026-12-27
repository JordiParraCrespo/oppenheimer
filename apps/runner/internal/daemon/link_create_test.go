package daemon

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// heldClone is git whose clone waits to be released, and fails if the
// context it runs on ended first — as a real clone killed with its context
// does.
type heldClone struct {
	*fake.Worktrees
	release chan struct{}
	mu      sync.Mutex
	clones  int
	forID   []string
	refs    []string // the ref each clone was asked to fetch
}

func (h *heldClone) Ensure(ctx context.Context, repo sessionsdomain.Repository, remote, ref string) error {
	h.mu.Lock()
	h.clones++
	h.forID = append(h.forID, sessionsdomain.SessionOf(ctx))
	h.refs = append(h.refs, ref)
	h.mu.Unlock()
	select {
	case <-h.release:
	case <-ctx.Done():
	}
	if err := ctx.Err(); err != nil {
		return sessionsdomain.ErrGitAbandoned.WithCause(err)
	}
	return h.Worktrees.Ensure(ctx, repo, remote, ref)
}

func newCreateHarness(t *testing.T) (*linkHandler, *sessionsapp.Service, *heldClone, *fake.Terminals) {
	t.Helper()
	terminals := fake.NewTerminals()
	git := &heldClone{Worktrees: fake.NewWorktrees(), release: make(chan struct{})}
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: terminals, Worktrees: git, Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()},
		Files: fake.NewFiles(),
	})
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := &linkHandler{
		daemon: &Daemon{Deps: Deps{Homes: personsHomes{}, Sessions: svc, Conversations: conversationsOf(svc, nil)}}, logger: logger,
		decided: map[string]bool{},
		life:    context.Background(), lanes: newLanes(),
	}
	// Never run: every send is ErrNotConnected, which is what a dropped link
	// looks like to the handler.
	client, err := link.New(link.Options{
		ControlPlaneURL: "http://127.0.0.1:1", Handler: h, Logger: logger,
		Token: func(context.Context) (string, error) { return "", nil },
	})
	if err != nil {
		t.Fatal(err)
	}
	h.client, h.reporter = client, link.NewReporter("run-test", client, logger)
	return h, svc, git, terminals
}

func message(t *testing.T, kind string, body map[string]any) link.Message {
	t.Helper()
	body["type"] = kind
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	return link.Message{Type: kind, Raw: raw}
}

const sessionUnderTest = "2ec946ef-7204-46ce-a722-6fa5904b371e"

func createMessage(t *testing.T, commandID string) link.Message {
	return message(t, "session.create", map[string]any{
		"commandId": commandID, "sessionId": sessionUnderTest, "agent": "claude-code",
		"sessionSlug": "bright-lark", "checkouts": []map[string]any{{
			"checkoutId": "c-1", "githubRepoId": 42, "repositoryFullName": "acme-labs/xrp-mobile", "baseBranch": "develop",
		}},
	})
}

func waitForState(t *testing.T, svc *sessionsapp.Service, want sessionsdomain.State) sessionsdomain.Session {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for {
		session, err := svc.Get(sessionUnderTest)
		if err == nil && session.State == want {
			return session
		}
		if time.Now().After(deadline) {
			t.Fatalf("session is %+v (err %v), want %s", session.State, err, want)
		}
		time.Sleep(time.Millisecond)
	}
}

// The #79 path: the link drops while a create is cloning, the control plane
// redelivers the create, and the user asks for a stop. The clone is not killed
// with the link, the redelivery does not clone again, and the stop runs, on
// the daemon's context, on the session they made.
func TestACreateOutlivesItsLinkAndWhatWaitedOnItRunsAfter(t *testing.T) {
	h, svc, git, terminals := newCreateHarness(t)
	linkCtx, dropLink := context.WithCancel(context.Background())

	h.Message(linkCtx, createMessage(t, "11111111-1111-4111-8111-111111111111"))
	// While it clones, the session is there to be asked about — which is
	// what the credential helper its clone calls does.
	creating := waitForState(t, svc, sessionsdomain.StateCreating)
	if creating.CheckoutID != "c-1" || creating.GithubRepoID != 42 {
		t.Fatalf("a session in creation names checkout %q/%d", creating.CheckoutID, creating.GithubRepoID)
	}
	dropLink()
	h.Message(linkCtx, createMessage(t, "22222222-2222-4222-8222-222222222222"))
	close(git.release)
	waitForState(t, svc, sessionsdomain.StateStarting)
	h.Message(linkCtx, message(t, "session.stop", map[string]any{
		"commandId": "33333333-3333-4333-8333-333333333333", "sessionId": sessionUnderTest,
	}))

	waitForState(t, svc, sessionsdomain.StateStopped)
	git.mu.Lock()
	defer git.mu.Unlock()
	if git.clones != 1 {
		t.Fatalf("cloned %d times; the redelivered create must find the session the first one made", git.clones)
	}
	if git.forID[0] != sessionUnderTest {
		t.Fatalf("the clone ran for session %q, want %q", git.forID[0], sessionUnderTest)
	}
	// The frame's base is the one ref a create fetches.
	if git.refs[0] != "develop" {
		t.Fatalf("the clone fetched %q, want the frame's base %q", git.refs[0], "develop")
	}
	if names, _ := terminals.List(context.Background()); len(names) != 0 {
		t.Fatalf("the stop did not end the tmux session: %v", names)
	}
}

// A stop or a close of a session whose clone is stuck ends the create at once,
// with the redelivered create queued behind it, and the control plane hears no
// failure. It hears a stopped one started and then stopped: its row is still
// starting when the stop beats the terminal, and a create is sent again for one
// of those at every hello, which would start the agent somebody stopped.
// Regresses if the command only waits its turn in the lane, or if the create
// it ended is reported failed, which turns the console's row red.
func TestAStuckCreateIsEndedByTheStopOrTheCloseOfItsSession(t *testing.T) {
	for _, kind := range []string{"session.stop", "session.close"} {
		t.Run(kind, func(t *testing.T) {
			h, svc, _, terminals := newCreateHarness(t)
			sent := &sentEvents{}
			h.reporter = link.NewReporter("run-test", sent, h.logger)
			h.credentials = newCredentialBroker(h.client, nil, svc.Get)
			svc.SetPublisher(h)

			h.Message(t.Context(), createMessage(t, "11111111-1111-4111-8111-111111111111"))
			waitForState(t, svc, sessionsdomain.StateCreating)
			h.Message(t.Context(), createMessage(t, "22222222-2222-4222-8222-222222222222"))
			h.Message(t.Context(), message(t, kind, map[string]any{
				"commandId": "33333333-3333-4333-8333-333333333333", "sessionId": sessionUnderTest,
				"acceptUnpushedWork": false,
			}))

			ended := make(chan struct{})
			go func() { h.lanes.running.Wait(); close(ended) }()
			select {
			case <-ended:
			case <-time.After(5 * time.Second):
				t.Fatal("the create is still stuck in its clone")
			}
			if up, _ := terminals.List(t.Context()); len(up) != 0 {
				t.Fatalf("still running: %v", up)
			}
			got := kinds(sent.take())
			if slices.Contains(got, "session.failed:") {
				t.Fatalf("reported %q", got)
			}
			if stopped := len(got) > 1 && slices.Equal(got[len(got)-2:], []string{"session.started:", "session.stopped:"}); stopped != (kind == "session.stop") {
				t.Fatalf("reported %q", got)
			}
			if closed := slices.Contains(got, "session.closed:"); closed != (kind == "session.close") {
				t.Fatalf("reported %q", got)
			}
			if len(h.decided) != 0 {
				t.Fatal("the host's next stop of the session would go unreported")
			}
		})
	}
}

// A create may carry several checkouts. The one the agent is to start in
// becomes the session's first, the rest keep the frame's order, and each
// keeps its own repository, base, directory and ids.
func TestCreateInputTakesEveryCheckoutAndPutsTheAgentsFirst(t *testing.T) {
	cwd := "c-api"
	in, err := createInput(link.SessionCreate{
		SessionID: sessionUnderTest, Agent: "claude-code", WorkspaceID: "ws-1", Branch: "feat/x",
		Checkouts: []link.Checkout{
			{CheckoutID: "c-web", GithubRepoID: 1, RepositoryFullName: "acme/web", DirectoryName: "web", BaseBranch: "main"},
			{CheckoutID: "c-api", GithubRepoID: 2, RepositoryFullName: "acme/api", DirectoryName: "api", BaseBranch: "develop"},
			{CheckoutID: "c-docs", GithubRepoID: 3, RepositoryFullName: "acme/docs", DirectoryName: "docs", BaseBranch: "main"},
		},
		CwdCheckoutID: &cwd,
	}, "acct-1")
	if err != nil {
		t.Fatal(err)
	}
	if in.CheckoutID != "c-api" || in.Repo != "acme/api" || in.BaseBranch != "develop" || in.Directory != "api" ||
		in.Remote != "https://github.com/acme/api.git" || in.GithubRepoID != 2 {
		t.Fatalf("first checkout = %+v, want the agent's", in)
	}
	if len(in.More) != 2 || in.More[0].CheckoutID != "c-web" || in.More[1].CheckoutID != "c-docs" ||
		in.More[1].Remote != "https://github.com/acme/docs.git" || in.More[0].GithubRepoID != 1 {
		t.Fatalf("more = %+v, want web then docs", in.More)
	}

	unknown := "c-elsewhere"
	for name, frame := range map[string]link.SessionCreate{
		"no checkout and no folder": {SessionID: sessionUnderTest, Agent: "claude-code"},
		"an agent checkout the frame lacks": {
			SessionID: sessionUnderTest, Agent: "claude-code", CwdCheckoutID: &unknown,
			Checkouts: []link.Checkout{{CheckoutID: "c-web", RepositoryFullName: "acme/web"}},
		},
	} {
		if _, err := createInput(frame, "acct-1"); err == nil {
			t.Fatalf("%s: accepted", name)
		}
	}
}

// A child the control plane made for a parent's ask is cut from the commit
// the parent's HEAD was at, and the create carries it on the checkout. The
// frame's start commit was dropped here, so every such child was cut from
// origin's base, without the parent's commits.
func TestCreateInputKeepsEachCheckoutsStartCommit(t *testing.T) {
	head := "0123456789abcdef0123456789abcdef01234567"
	in, err := createInput(link.SessionCreate{
		SessionID: sessionUnderTest, Agent: "claude-code", WorkspaceID: "ws-1", Branch: "feat/x",
		Checkouts: []link.Checkout{
			{CheckoutID: "c-web", GithubRepoID: 1, RepositoryFullName: "acme/web", DirectoryName: "web", BaseBranch: "main", StartCommit: head},
			{CheckoutID: "c-api", GithubRepoID: 2, RepositoryFullName: "acme/api", DirectoryName: "api", BaseBranch: "main", StartCommit: head},
		},
	}, "acct-1")
	if err != nil {
		t.Fatal(err)
	}
	if in.StartCommit != head || len(in.More) != 1 || in.More[0].StartCommit != head {
		t.Fatalf("start commits = %q, %+v", in.StartCommit, in.More)
	}
}
