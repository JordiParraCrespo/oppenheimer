package daemon

import (
	"context"
	"io"
	"log/slog"
	"reflect"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
)

// fakeAntigravity is Remote Agents as `agy` answers it: every start opens
// conv_1 and keeps the arguments it was run with.
type fakeAntigravity struct{ starts [][]string }

func (f *fakeAntigravity) Start(_ context.Context, args []string) (cloud.Started, error) {
	f.starts = append(f.starts, args)
	return cloud.Started{ID: "conv_1", URL: cloud.AntigravityHome}, nil
}

func antigravityCreate(project string) link.SessionCreate {
	m := link.SessionCreate{
		Type: "session.create", CommandID: "c-s-1", SessionID: "s-1", Agent: antigravityCloudAgent,
		Prompt: "Fix the wallet list",
		Launch: link.LaunchOptions{Model: "gemini-4-neon", Permission: "auto"},
		Checkouts: []link.Checkout{{
			CheckoutID: "k-1", GithubRepoID: 42, RepositoryFullName: "acme-labs/xrp-mobile", BaseBranch: "develop",
		}},
		Cloud: &link.SessionCreateCloud{Sealed: "unused"},
	}
	if project != "" {
		m.Launch.Remote = &link.LaunchOptionsRemote{Project: project}
	}
	return m
}

func newAntigravityHarness(t *testing.T) (*linkHandler, *fakeAntigravity, *sentEvents) {
	t.Helper()
	agy := &fakeAntigravity{}
	sent := &sentEvents{}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := &linkHandler{
		daemon: &Daemon{Deps: Deps{Homes: personsHomes{}, Paths: layout.Paths{Home: t.TempDir()}, AntigravityCloud: agy}},
		logger: logger, life: context.Background(), client: sent,
	}
	h.reporter = link.NewReporter("run-test", sent, logger)
	return h, agy, sent
}

// The conversation opens in the Remote Agents project the create names, with
// the launch's model and permission and the task, with nothing cloned, and is
// reported as the session's; sent again, the create starts nothing more.
func TestAnAntigravityCloudCreateOpensTheConversationInItsProject(t *testing.T) {
	h, agy, sent := newAntigravityHarness(t)
	h.createCloud(context.Background(), antigravityCreate("Payments"))

	want := []string{"--model", "gemini-4-neon", "--remote-agent", "--project=Payments", "--prompt-interactive", "Fix the wallet list"}
	if len(agy.starts) != 1 || !reflect.DeepEqual(agy.starts[0], want) {
		t.Fatalf("starts = %q, want %q", agy.starts, want)
	}
	if got := kinds(sent.take()); len(got) != 1 || got[0] != "session.started:conv_1" {
		t.Fatalf("events = %q", got)
	}

	h.cloudStarts.Delete("s-1")
	h.createCloud(context.Background(), antigravityCreate("Payments"))
	if len(agy.starts) != 1 {
		t.Fatalf("a create sent again opened another conversation: %q", agy.starts)
	}
}

// A create with no project would open the conversation in whichever project
// `agy` last used: it is refused instead.
func TestAnAntigravityCloudCreateWithoutAProjectIsRefused(t *testing.T) {
	h, agy, sent := newAntigravityHarness(t)
	h.createCloud(context.Background(), antigravityCreate(""))
	if len(agy.starts) != 0 {
		t.Fatalf("started without a project: %q", agy.starts)
	}
	if got := kinds(sent.take()); len(got) != 1 || got[0] != "session.failed:" {
		t.Fatalf("events = %q", got)
	}
}

// brokenAntigravity panics on its first start, as a bug would.
type brokenAntigravity struct{ fakeAntigravity }

func (b *brokenAntigravity) Start(ctx context.Context, args []string) (cloud.Started, error) {
	started, err := b.fakeAntigravity.Start(ctx, args)
	if len(b.starts) == 1 {
		panic("bug")
	}
	return started, err
}

// What breaks this: Try again doing nothing, for as long as the runner lives,
// after a bug stopped the first start.
func TestACloudCreateThatPanickedCanBeSentAgain(t *testing.T) {
	h, _, sent := newAntigravityHarness(t)
	h.daemon.AntigravityCloud = &brokenAntigravity{}
	m := antigravityCreate("Payments")
	for range 2 {
		h.tracked(m, func() { h.createCloud(t.Context(), m) })()
	}
	if got := kinds(sent.take()); !reflect.DeepEqual(got, []string{"session.failed:", "session.started:conv_1"}) {
		t.Fatalf("events = %q", got)
	}
}
