package daemon

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp"

	hostfake "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"

	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"

	pairmemory "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"

	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"

	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"

	waapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/app"
)

// closingDevice is a WhatsApp device that says when it was opened and closed.
type closingDevice struct {
	noDevice
	opened, closed chan struct{}
}

func (d closingDevice) Open(context.Context, waapp.Events) (waapp.Paired, error) {
	close(d.opened)
	return waapp.Paired{}, nil
}
func (d closingDevice) Close() { close(d.closed) }

// An account's link is started again when another account becomes the
// machine's first, and its new WhatsApp device opens the file the last one
// had. Two open at once answer the same person twice.
func TestALinkThatStopsHasClosedItsWhatsAppDevice(t *testing.T) {
	a, identities := pairedApp(t, "http://127.0.0.1:1")
	device := closingDevice{opened: make(chan struct{}), closed: make(chan struct{})}
	a.WhatsApp = whatsapp.Module{Service: waapp.New(waapp.Options{Device: device, Outbox: emptyOutbox{}, Logger: quietLogger()})}
	ctx, cancel := context.WithCancel(t.Context())
	stopped := runLink(t, ctx, a, identities)
	<-device.opened
	cancel()
	<-stopped
	select {
	case <-device.closed:
	default:
		t.Fatal("the link stopped and left its WhatsApp device open")
	}
}

// Unpairing from the console ends the link by itself: everything started for
// the account stops with it, and then its sessions do.
func TestAnUnpairedLinkStopsItsDeviceAndItsSessions(t *testing.T) {
	controlPlane := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set(link.RefusalHeader, link.RefusalUnpaired)
		w.WriteHeader(http.StatusGone)
	}))
	defer controlPlane.Close()
	a, identities := pairedApp(t, controlPlane.URL)
	device := closingDevice{opened: make(chan struct{}), closed: make(chan struct{})}
	a.WhatsApp = whatsapp.Module{Service: waapp.New(waapp.Options{Device: device, Outbox: emptyOutbox{}, Logger: quietLogger()})}
	if _, err := a.Sessions.ForAccount("acct_a", nil).Create(t.Context(), sessionsapp.CreateInput{
		ID: sessionOfA, Repo: "acme-labs/xrp-mobile", Remote: "https://github.test/acme-labs/xrp-mobile.git",
		BaseBranch: "main", Agent: sessionsdomain.AgentClaude,
	}); err != nil {
		t.Fatal(err)
	}
	<-runLink(t, t.Context(), a, identities)
	select {
	case <-device.closed:
	case <-time.After(5 * time.Second):
		t.Fatal("the unpaired link left its WhatsApp device open")
	}
	if session, err := a.Sessions.Get(sessionOfA); err != nil || session.State != sessionsdomain.StateStopped {
		t.Fatalf("the session is %s (%v), want stopped", session.State, err)
	}
	if identity, err := a.Pairing.Identity(); err != nil || !identity.Revoked() {
		t.Fatalf("the identity is not marked revoked: %v", err)
	}
}

// A command is cancelled and waited for before what it uses is closed.
func TestStoppingCommandsWaitsForTheOneRunning(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := &linkHandler{lanes: newLanes()}
		h.life, h.endLife = context.WithCancel(t.Context())
		cleaned := false
		h.lanes.run("session", func() {
			<-h.life.Done()
			time.Sleep(time.Second)
			cleaned = true
		})
		if err := h.stopCommands(t.Context()); err != nil || !cleaned {
			t.Fatalf("cleaned up = %v, %v", cleaned, err)
		}
		h.lanes.run("session", func() { t.Error("a command ran after the stop") })
	})
}

// A stop that never ran, because the host was unpaired while it queued or
// before it came, no longer waits on its session: one paired again and
// restarted is made. Regresses if the wait outlives the command, and every later
// restart of that session is cut short.
func TestADroppedStopLeavesItsSessionAlone(t *testing.T) {
	h, svc, git, _ := newCreateHarness(t)
	h.lanes.run(sessionUnderTest, func() { <-git.release })
	stop := message(t, "session.stop", map[string]any{
		"commandId": "33333333-3333-4333-8333-333333333333", "sessionId": sessionUnderTest,
	})
	h.Message(t.Context(), stop)
	if h.lanes.close(time.Millisecond) {
		t.Fatal("the lane was idle, so the stop did not queue")
	}
	h.Message(t.Context(), stop)
	close(git.release)

	in, err := createInput(link.SessionCreate{SessionID: sessionUnderTest, Agent: "claude-code",
		Checkouts: []link.Checkout{{CheckoutID: "c-1", RepositoryFullName: "acme/web", BaseBranch: "main"}}}, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(t.Context(), in); err != nil {
		t.Fatalf("create after the stops were dropped: %v", err)
	}
}

// A runner told to stop cancels the create it is on, and the next runner
// finishes it. Told so while the link is still up, the console would show the
// session as failed.
func TestAStopCancelsCommandsOnlyOnceTheLinkIsClosed(t *testing.T) {
	controlPlane := welcoming(t)
	a, identities := pairedApp(t, controlPlane)
	t.Setenv(layout.EnvWhatsApp, "off")
	a.Host = hostapp.New(hostapp.Options{Prober: hostfake.New(), WorkspaceRoot: t.TempDir()})
	ctx, cancel := context.WithCancel(t.Context())
	stopped := runLink(t, ctx, a, identities)
	waitForLinks(t, a, "acct_a")
	h := a.links.get("acct_a")
	for deadline := time.Now().Add(5 * time.Second); !h.client.(*link.Client).Live(); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the link never came up")
		}
	}

	sent := make(chan error, 1)
	h.lanes.run("session", func() {
		<-h.life.Done()
		sent <- h.client.Send(link.CommandFailed{Type: "command.failed", CommandID: "c", Code: "RUNNER_000", Detail: "context canceled"})
	})
	cancel()
	if err := <-sent; !errors.Is(err, link.ErrNotConnected) {
		t.Fatalf("a cancelled command could still report itself failed: %v", err)
	}
	<-stopped
}

// welcoming is a control plane that takes a link and says nothing more on it.
func welcoming(t *testing.T) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow() //nolint:errcheck // the test is over
		conn.SetReadLimit(link.MaxFrameBytes)
		if _, _, err := conn.Read(r.Context()); err != nil {
			return
		}
		_ = wsjson.Write(r.Context(), conn, link.Welcome{
			Type: "welcome", Protocol: link.ProtocolVersion, KeyFingerprint: pairmemory.New().Response.Fingerprint, HostID: "host_a", Epoch: 1,
		})
		for {
			if _, _, err := conn.Read(r.Context()); err != nil {
				return
			}
		}
	}))
	t.Cleanup(server.Close)
	return server.URL
}

// pairedApp is a machine one account paired, its sessions on fakes.
func pairedApp(t *testing.T, controlPlane string) (*Daemon, *pairapp.Identities) {
	t.Helper()
	t.Setenv(layout.EnvTelegram, "off")
	home := filepath.Join(t.TempDir(), "home")
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: t.TempDir()}, Files: fake.NewFiles(),
	})
	if err != nil {
		t.Fatal(err)
	}
	cp := pairmemory.New()
	cp.Response.AccountID, cp.Response.HostID = "acct_a", "host_a"
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(home), ControlPlane: cp, Signer: pairtoken.New(),
	})
	if _, err := identities.Register(t.Context(), pairapp.IdentitiesRegisterInput{RegisterInput: pairapp.RegisterInput{
		Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: controlPlane, Name: "mac",
	}}); err != nil {
		t.Fatal(err)
	}
	return &Daemon{Deps: Deps{Homes: personsHomes{},
		Paths: layout.Paths{Home: home}, Identities: identities, Pairing: identities.Primary(), Sessions: svc,
		Conversations: conversationsOf(svc, nil),
	}, links: newAccountLinks(svc)}, identities
}

// runLink runs the paired account's link and closes the channel once it has
// stopped.
func runLink(t *testing.T, ctx context.Context, a *Daemon, identities *pairapp.Identities) <-chan struct{} {
	t.Helper()
	pairing, err := identities.For("acct_a")
	if err != nil {
		t.Fatal(err)
	}
	identity, err := pairing.Identity()
	if err != nil {
		t.Fatal(err)
	}
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		a.linkLoop(ctx, quietLogger(), identity, pairing, true)
	}()
	return stopped
}
