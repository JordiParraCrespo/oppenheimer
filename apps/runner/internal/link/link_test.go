package link_test

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/coder/websocket"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// A fake control plane: accepts the upgrade, checks the bearer, reads hello,
// answers welcome (or a hint), and hands the socket to the test.

type controlPlane struct {
	t           *testing.T
	server      *httptest.Server
	fingerprint string
	refuse      *link.Hint
	gone        bool
	// strangerGone answers a bare 410, as a proxy in front of the control
	// plane might: not the control plane's verdict.
	strangerGone bool
	// drops is the code every link is closed with as soon as it is up.
	drops websocket.StatusCode
	// unreadable refuses every hello as one it cannot read.
	unreadable bool
	mu         sync.Mutex
	bearers    []string
	conns      chan *websocket.Conn
	hellos     chan link.Hello
}

func newControlPlane(t *testing.T) *controlPlane {
	cp := &controlPlane{t: t, fingerprint: strings.Repeat("ab", 32), conns: make(chan *websocket.Conn, 8), hellos: make(chan link.Hello, 8)}
	var epochs uint64
	cp.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != link.Path {
			http.NotFound(w, r)
			return
		}
		bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		cp.mu.Lock()
		cp.bearers = append(cp.bearers, bearer)
		cp.mu.Unlock()
		if bearer == "" || bearer == "bad" {
			http.Error(w, "boot assertion rejected", http.StatusUnauthorized)
			return
		}
		if cp.gone {
			w.Header().Set(link.RefusalHeader, link.RefusalUnpaired)
			http.Error(w, "this host was unpaired", http.StatusGone)
			return
		}
		if cp.strangerGone {
			http.Error(w, "gone", http.StatusGone)
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		// The control plane's `maxPayload`: what the runner may send, and no more.
		conn.SetReadLimit(link.MaxFrameBytes)
		ctx := context.Background()
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var hello link.Hello
		if err := json.Unmarshal(data, &hello); err != nil || hello.Type != "hello" || cp.unreadable {
			conn.Close(4400, "hello expected")
			return
		}
		cp.hellos <- hello
		if cp.refuse != nil {
			body, _ := json.Marshal(cp.refuse)
			_ = conn.Write(ctx, websocket.MessageText, body)
			conn.Close(4426, "update required")
			return
		}
		epochs++
		body, _ := json.Marshal(link.Welcome{Type: "welcome", Protocol: link.ProtocolVersion, KeyFingerprint: cp.fingerprint, HostID: "host-1", Epoch: epochs})
		_ = conn.Write(ctx, websocket.MessageText, body)
		if cp.drops != 0 {
			conn.Close(cp.drops, "dropped")
			return
		}
		cp.conns <- conn
	}))
	t.Cleanup(cp.server.Close)
	return cp
}

func (cp *controlPlane) bearerCount() int {
	cp.mu.Lock()
	defer cp.mu.Unlock()
	return len(cp.bearers)
}

// recorder is a Handler that records what the link told it.
type recorder struct {
	mu           sync.Mutex
	connected    []uint64
	disconnected []uint64
	messages     []link.Message
	frames       [][]byte
}

func (r *recorder) Hello(context.Context) (link.Hello, error) {
	return link.Hello{RunnerVersion: "0.4.1", RunID: "run-1", Host: hostdomain.Facts{Platform: "linux", Arch: "amd64", Tools: []hostdomain.Tool{}}, Sessions: []link.SessionSnapshot{}}, nil
}

func (r *recorder) Heartbeat(context.Context) (link.Heartbeat, error) {
	return link.Heartbeat{Channel: "stable", Host: hostdomain.Facts{Platform: "linux"}, Sessions: []link.SessionSnapshot{}}, nil
}

func (r *recorder) Connected(_ context.Context, epoch uint64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.connected = append(r.connected, epoch)
}

func (r *recorder) Disconnected(epoch uint64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.disconnected = append(r.disconnected, epoch)
}

func (r *recorder) Message(_ context.Context, msg link.Message) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.messages = append(r.messages, msg)
}

func (r *recorder) Frame(_ context.Context, id uint32, bytes []byte) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.frames = append(r.frames, link.EncodeFrame(id, bytes))
}

func (r *recorder) count(of func(*recorder) int) func() int {
	return func() int {
		r.mu.Lock()
		defer r.mu.Unlock()
		return of(r)
	}
}

func eventually(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

func client(t *testing.T, cp *controlPlane, handler link.Handler, token string) *link.Client {
	t.Helper()
	c, err := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return token, nil },
		Fingerprint:     cp.fingerprint,
		Handler:         handler,
		Logger:          slog.New(slog.NewTextHandler(testWriter{t}, &slog.HandlerOptions{Level: slog.LevelDebug})),
		Ladder:          []time.Duration{20 * time.Millisecond},
		Heartbeat:       50 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

type testWriter struct{ t *testing.T }

func (w testWriter) Write(p []byte) (int, error) {
	w.t.Log(strings.TrimSpace(string(p)))
	return len(p), nil
}

func TestDialsWithABootTokenSaysHelloAndReadsWelcome(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	c := client(t, cp, rec, "token-1")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)

	hello := <-cp.hellos
	if hello.Protocol != (link.Range{Min: 1, Max: 1}) || hello.RunID != "run-1" {
		t.Fatalf("hello = %+v", hello)
	}
	eventually(t, "connected callback", func() bool { return rec.count(func(r *recorder) int { return len(r.connected) })() == 1 })
	if !c.Live() || c.Epoch() != 1 {
		t.Fatalf("live=%v epoch=%d", c.Live(), c.Epoch())
	}
	cp.mu.Lock()
	bearer := cp.bearers[0]
	cp.mu.Unlock()
	if bearer != "token-1" {
		t.Fatalf("bearer = %q", bearer)
	}
}

func TestRedialsWithAFreshTokenAndBumpsTheEpoch(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	tokens := 0
	c, _ := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token: func(context.Context) (string, error) {
			tokens++
			return "token-" + string(rune('0'+tokens)), nil
		},
		Fingerprint: cp.fingerprint, Handler: rec,
		Ladder: []time.Duration{20 * time.Millisecond}, Heartbeat: time.Hour,
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)

	first := <-cp.conns
	eventually(t, "first link", func() bool { return c.Epoch() == 1 })
	first.Close(websocket.StatusGoingAway, "relay restarting")

	<-cp.conns
	eventually(t, "second link", func() bool { return c.Epoch() == 2 })
	eventually(t, "disconnect callback for epoch 1", func() bool {
		rec.mu.Lock()
		defer rec.mu.Unlock()
		return len(rec.disconnected) == 1 && rec.disconnected[0] == 1
	})
	if cp.bearerCount() != 2 {
		t.Fatalf("expected a new token per dial, saw %d", cp.bearerCount())
	}
}

// What breaks this: a host that is offline and cannot say for how long, or why.
func TestALinkSaysSinceWhenItIsDownAndWhy(t *testing.T) {
	cp := newControlPlane(t)
	c, _ := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return "token", nil },
		Fingerprint:     cp.fingerprint, Handler: &recorder{},
		Ladder: []time.Duration{20 * time.Millisecond}, Heartbeat: time.Hour,
	})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go c.Run(ctx)
	conn := <-cp.conns
	eventually(t, "up", func() bool { state := c.State(); return state.Up && state.Err == nil })

	cp.server.Config.SetKeepAlivesEnabled(false)
	_ = cp.server.Listener.Close()
	before := time.Now()
	conn.Close(websocket.StatusGoingAway, "relay stopping")
	eventually(t, "down", func() bool { state := c.State(); return !state.Up && state.Err != nil })
	went := c.State().Since
	eventually(t, "a later try", func() bool { return strings.Contains(c.State().Err.Error(), "dial") })
	if since := c.State().Since; !since.Equal(went) || since.Before(before) {
		t.Fatalf("down since %v, then since %v: a try that failed moved it", went, since)
	}
}

func TestRefusesAControlPlaneWithAnotherKey(t *testing.T) {
	cp := newControlPlane(t)
	cp.fingerprint = strings.Repeat("cd", 32)
	rec := &recorder{}
	c, _ := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return "token", nil },
		Fingerprint:     strings.Repeat("ab", 32), Handler: rec,
		Ladder: []time.Duration{20 * time.Millisecond}, Heartbeat: time.Hour,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	c.Run(ctx)
	if c.Epoch() != 0 {
		t.Fatalf("a mismatched fingerprint must never become a link; epoch=%d", c.Epoch())
	}
	rec.mu.Lock()
	defer rec.mu.Unlock()
	if len(rec.connected) != 0 {
		t.Fatal("connected callback ran for a refused link")
	}
}

func TestSurfacesAnUpdateRequiredHintAtHello(t *testing.T) {
	cp := newControlPlane(t)
	cp.refuse = &link.Hint{Type: "hint", Kind: link.HintUpdateRequired, Detail: "below min_supported"}
	rec := &recorder{}
	c := client(t, cp, rec, "token")
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	c.Run(ctx)
	rec.mu.Lock()
	defer rec.mu.Unlock()
	if len(rec.messages) == 0 || rec.messages[0].Type != "hint" {
		t.Fatalf("hint not surfaced: %+v", rec.messages)
	}
}

// The update loop goes back a version on these, so only a try this version
// fails itself may count: not a control plane that cannot be reached, and not
// one that asks for a newer version.
func TestCountsTheTriesThisVersionFailsItself(t *testing.T) {
	good := func(context.Context) (string, error) { return "token", nil }
	for name, tc := range map[string]struct {
		set    func(*controlPlane)
		token  func(context.Context) (string, error)
		counts bool
	}{
		"a hello it cannot read":   {func(cp *controlPlane) { cp.unreadable = true }, good, true},
		"a protocol too new":       {func(cp *controlPlane) { cp.refuse = &link.Hint{Type: "hint", Kind: link.HintBlocked} }, good, true},
		"a token it does not take": {func(*controlPlane) {}, func(context.Context) (string, error) { return "bad", nil }, true},
		"a bug on the way":         {func(*controlPlane) {}, func(context.Context) (string, error) { panic("no key") }, true},
		"a protocol too old":       {func(cp *controlPlane) { cp.refuse = &link.Hint{Type: "hint", Kind: link.HintUpdateRequired} }, good, false},
		"a link it drops as wrong": {func(cp *controlPlane) { cp.drops = link.CloseHelloExpected }, good, true},
		"a link it drops, leaving": {func(cp *controlPlane) { cp.drops = websocket.StatusGoingAway }, good, false},
		"a proxy with nobody home": {func(cp *controlPlane) { cp.strangerGone = true }, good, false},
	} {
		t.Run(name, func(t *testing.T) {
			cp := newControlPlane(t)
			tc.set(cp)
			c, err := link.New(link.Options{
				ControlPlaneURL: cp.server.URL, Token: tc.token, Fingerprint: cp.fingerprint, Handler: &recorder{},
				Logger: slog.New(slog.DiscardHandler), Ladder: []time.Duration{5 * time.Millisecond},
			})
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go c.Run(ctx)
			eventually(t, "three tries", func() bool { steps, _ := c.Progress(); return steps > 6 })
			if n := c.State().Faults; tc.counts != (n >= 3) || !tc.counts && n != 0 {
				t.Fatalf("%d counted", n)
			}
		})
	}
}

func TestCarriesFramesAndControlMessagesBothWays(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	c := client(t, cp, rec, "token")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)
	conn := <-cp.conns
	eventually(t, "link", c.Live)

	// Control plane → runner: a session.attach and a binary frame.
	body, _ := json.Marshal(link.SessionAttach{Type: "session.attach", CommandID: "c1", SessionID: "s1", AttachmentID: 7, Cols: 80, Rows: 24})
	if err := conn.Write(ctx, websocket.MessageText, body); err != nil {
		t.Fatal(err)
	}
	if err := conn.Write(ctx, websocket.MessageBinary, link.EncodeFrame(7, []byte("ls\r"))); err != nil {
		t.Fatal(err)
	}
	eventually(t, "attach message", func() bool { return rec.count(func(r *recorder) int { return len(r.messages) })() >= 1 })
	eventually(t, "frame", func() bool { return rec.count(func(r *recorder) int { return len(r.frames) })() == 1 })
	rec.mu.Lock()
	var attach link.SessionAttach
	_ = rec.messages[0].Decode(&attach)
	frame := rec.frames[0]
	rec.mu.Unlock()
	if attach.AttachmentID != 7 || attach.Cols != 80 {
		t.Fatalf("attach = %+v", attach)
	}
	if id, bytes, _ := link.DecodeFrame(frame); id != 7 || string(bytes) != "ls\r" {
		t.Fatalf("frame = %d %q", id, bytes)
	}

	// Runner → control plane: a PTY frame, then a command.failed. Control
	// frames jump the PTY queue, so each is read before the next is sent.
	if err := c.SendFrame(ctx, 7, []byte("$ ")); err != nil {
		t.Fatal(err)
	}
	kind, data := readUntil(t, conn, "the PTY frame", notHeartbeat)
	if kind != websocket.MessageBinary {
		t.Fatalf("expected a binary frame first: %v %s", kind, data)
	}
	if id, bytes, _ := link.DecodeFrame(data); id != 7 || string(bytes) != "$ " {
		t.Fatalf("frame = %d %q", id, bytes)
	}
	if err := c.Send(link.CommandFailed{Type: "command.failed", CommandID: "c2", Code: "SESS_003"}); err != nil {
		t.Fatal(err)
	}
	kind, data = readUntil(t, conn, "command.failed", notHeartbeat)
	if kind != websocket.MessageText || messageType(data) != "command.failed" {
		t.Fatalf("expected command.failed: %v %s", kind, data)
	}

	// The heartbeat arrives on its own.
	readUntil(t, conn, "a heartbeat", func(kind websocket.MessageType, data []byte) bool {
		return !notHeartbeat(kind, data)
	})
}

// An attachment's attachment.closed is sent after the frames queued before
// it. The control plane forgets the attachment on the close, so a close that
// jumped the queue (as other control frames do) dropped the frames still
// waiting: a preview's download stalled short of its end.
func TestSendsAnAttachmentsCloseAfterTheFramesQueuedBeforeIt(t *testing.T) {
	cp := newControlPlane(t)
	c := client(t, cp, &recorder{}, "token")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)
	conn := <-cp.conns
	conn.SetReadLimit(link.MaxFrameBytes)
	eventually(t, "link", c.Live)

	const frames = 32
	chunk := make([]byte, 64*1024)
	for range frames {
		if err := c.SendFrame(ctx, 7, chunk); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Send(link.AttachmentClosed{Type: "attachment.closed", AttachmentID: 7, Reason: "port closed"}); err != nil {
		t.Fatal(err)
	}
	for received := 0; ; {
		kind, data := readUntil(t, conn, "a frame or the close", notHeartbeat)
		if kind == websocket.MessageBinary {
			received++
			continue
		}
		if messageType(data) != "attachment.closed" {
			t.Fatalf("unexpected message %s", data)
		}
		if received != frames {
			t.Fatalf("attachment.closed arrived after %d of %d frames", received, frames)
		}
		return
	}
}

// readUntil reads what the runner sends until accept takes a message, and
// fails the test if none does within 2 s. The runner heartbeats every
// Heartbeat interval on its own clock, so a heartbeat can land between
// anything the test sends and what it reads back.
func readUntil(t *testing.T, conn *websocket.Conn, what string, accept func(websocket.MessageType, []byte) bool) (websocket.MessageType, []byte) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("waited 2 s for %s: %v", what, err)
		}
		if accept(kind, data) {
			return kind, data
		}
	}
}

// notHeartbeat accepts anything but a control message whose type is heartbeat.
func notHeartbeat(kind websocket.MessageType, data []byte) bool {
	return kind != websocket.MessageText || messageType(data) != "heartbeat"
}

// messageType is a control message's `type`, or "" for anything else.
func messageType(data []byte) string {
	var envelope struct {
		Type string `json:"type"`
	}
	if json.Unmarshal(data, &envelope) != nil {
		return ""
	}
	return envelope.Type
}

func TestSendBetweenLinksIsRefusedNotQueued(t *testing.T) {
	cp := newControlPlane(t)
	c := client(t, cp, &recorder{}, "token")
	if err := c.Send(link.CommandFailed{Type: "command.failed"}); !errors.Is(err, link.ErrNotConnected) {
		t.Fatalf("expected ErrNotConnected, got %v", err)
	}
}

func TestRejectsAControlPlaneURLThatIsNotHTTP(t *testing.T) {
	_, err := link.New(link.Options{
		ControlPlaneURL: "ftp://example.com",
		Token:           func(context.Context) (string, error) { return "", nil },
		Handler:         &recorder{},
	})
	if err == nil {
		t.Fatal("expected an error")
	}
}

func pingingClient(t *testing.T, cp *controlPlane, handler link.Handler) *link.Client {
	t.Helper()
	c, err := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return "token", nil },
		Fingerprint:     cp.fingerprint,
		Handler:         handler,
		Logger:          slog.New(slog.NewTextHandler(testWriter{t}, &slog.HandlerOptions{Level: slog.LevelDebug})),
		Ladder:          []time.Duration{time.Hour},
		Heartbeat:       time.Hour,
		Ping:            30 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// A control plane that stops answering — a TCP connection that died without a
// close — is noticed by the ping, not by waiting for a write to fail.
func TestDropsALinkWhosePingsGoUnanswered(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	c := pingingClient(t, cp, rec)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)
	// Nobody reads this end, so no pong is ever sent.
	<-cp.conns
	eventually(t, "link", c.Live)
	eventually(t, "the unanswered ping to end the link", func() bool {
		return rec.count(func(r *recorder) int { return len(r.disconnected) })() == 1
	})
}

// Pings ride the one writer between frames: a busy, healthy link keeps
// answering them and stays up.
func TestKeepsAHealthyBusyLinkUpAcrossPings(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	c := pingingClient(t, cp, rec)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go c.Run(ctx)
	conn := <-cp.conns
	eventually(t, "link", c.Live)

	received := make(chan struct{}, 1024)
	go func() {
		for {
			if _, _, err := conn.Read(ctx); err != nil {
				return
			}
			received <- struct{}{}
		}
	}()
	deadline := time.Now().Add(300 * time.Millisecond) // ten ping intervals
	sent := 0
	for time.Now().Before(deadline) {
		if err := c.SendFrame(ctx, 1, []byte("x")); err != nil {
			t.Fatalf("frame %d: %v", sent, err)
		}
		sent++
		time.Sleep(2 * time.Millisecond)
	}
	for range sent {
		select {
		case <-received:
		case <-time.After(time.Second):
			t.Fatal("frames stopped arriving")
		}
	}
	if !c.Live() || rec.count(func(r *recorder) int { return len(r.disconnected) })() != 0 {
		t.Fatal("a healthy link was dropped")
	}
}

func TestStopsDiallingWhenTheHandshakeSaysUnpaired(t *testing.T) {
	cp := newControlPlane(t)
	cp.gone = true
	unpaired := 0
	c, err := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return "good", nil },
		Fingerprint:     cp.fingerprint,
		Handler:         &recorder{},
		Logger:          slog.New(slog.NewTextHandler(testWriter{t}, nil)),
		Ladder:          []time.Duration{time.Millisecond},
		OnUnpaired:      func(bool) { unpaired++ },
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := c.Run(ctx); !errors.Is(err, link.ErrUnpaired) {
		t.Fatalf("Run = %v, want ErrUnpaired", err)
	}
	// One dial, not a ladder of them: a 410 is not retried.
	if got := cp.bearerCount(); got != 1 {
		t.Fatalf("dialled %d times, want 1", got)
	}
	if unpaired != 1 {
		t.Fatalf("OnUnpaired ran %d times, want 1", unpaired)
	}
}

func TestStopsDiallingWhenALiveLinkIsClosedAsUnpaired(t *testing.T) {
	cp := newControlPlane(t)
	rec := &recorder{}
	c := client(t, cp, rec, "good")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- c.Run(ctx) }()

	conn := <-cp.conns
	eventually(t, "the link to come up", c.Live)
	conn.Close(link.CloseUnpaired, "host unpaired")

	select {
	case err := <-done:
		if !errors.Is(err, link.ErrUnpaired) {
			t.Fatalf("Run = %v, want ErrUnpaired", err)
		}
	case <-ctx.Done():
		t.Fatal("Run kept dialling after the link was closed as unpaired")
	}
	if got := cp.bearerCount(); got != 1 {
		t.Fatalf("dialled %d times, want 1", got)
	}
}

// The owner ticked "also clean up this machine": the close says so, and
// OnUnpaired is told to wipe. A plain unpair is not.
func TestAnUnpairedCloseSaysWhetherToWipe(t *testing.T) {
	for _, tc := range []struct {
		reason string
		wipe   bool
	}{{"host unpaired", false}, {link.CloseReasonWipe, true}} {
		t.Run(tc.reason, func(t *testing.T) {
			cp := newControlPlane(t)
			var wiped []bool
			c, err := link.New(link.Options{
				ControlPlaneURL: cp.server.URL,
				Token:           func(context.Context) (string, error) { return "good", nil },
				Fingerprint:     cp.fingerprint,
				Handler:         &recorder{},
				Logger:          slog.New(slog.NewTextHandler(testWriter{t}, nil)),
				Ladder:          []time.Duration{time.Millisecond},
				OnUnpaired:      func(wipe bool) { wiped = append(wiped, wipe) },
			})
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			done := make(chan error, 1)
			go func() { done <- c.Run(ctx) }()

			conn := <-cp.conns
			eventually(t, "the link to come up", c.Live)
			conn.Close(link.CloseUnpaired, tc.reason)

			select {
			case err := <-done:
				if !errors.Is(err, link.ErrUnpaired) || errors.Is(err, link.ErrWipe) != tc.wipe {
					t.Fatalf("Run = %v, want ErrUnpaired with wipe %v", err, tc.wipe)
				}
			case <-ctx.Done():
				t.Fatal("Run kept dialling after the link was closed as unpaired")
			}
			if len(wiped) != 1 || wiped[0] != tc.wipe {
				t.Fatalf("OnUnpaired got %v, want [%v]", wiped, tc.wipe)
			}
		})
	}
}

func TestKeepsDiallingThroughAProxysBare410(t *testing.T) {
	cp := newControlPlane(t)
	cp.strangerGone = true
	unpaired := 0
	c, err := link.New(link.Options{
		ControlPlaneURL: cp.server.URL,
		Token:           func(context.Context) (string, error) { return "good", nil },
		Fingerprint:     cp.fingerprint,
		Handler:         &recorder{},
		Logger:          slog.New(slog.NewTextHandler(testWriter{t}, nil)),
		Ladder:          []time.Duration{time.Millisecond},
		OnUnpaired:      func(bool) { unpaired++ },
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- c.Run(ctx) }()

	// A 410 without the control plane's refusal header is a drop like any
	// other: the ladder keeps going, and nothing is recorded as unpaired.
	eventually(t, "a second dial", func() bool { return cp.bearerCount() >= 2 })
	cancel()
	if err := <-done; errors.Is(err, link.ErrUnpaired) {
		t.Fatal("a bare 410 was taken as the control plane unpairing this host")
	}
	if unpaired != 0 {
		t.Fatalf("OnUnpaired ran %d times for a proxy's 410", unpaired)
	}
}

// brokenOnce is a handler whose first heartbeat meets a bug.
type brokenOnce struct {
	recorder
	broken atomic.Bool
}

func (b *brokenOnce) Heartbeat(ctx context.Context) (link.Heartbeat, error) {
	if b.broken.CompareAndSwap(false, true) {
		panic("a session with no screen")
	}
	return b.recorder.Heartbeat(ctx)
}

// A bug met while a heartbeat was built ended the runner. It ends the link,
// which is dialled again.
func TestABugWhileALinkIsUpDropsTheLinkAndDialsAgain(t *testing.T) {
	cp := newControlPlane(t)
	rec := &brokenOnce{}
	c := client(t, cp, rec, "token")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go c.Run(ctx)
	eventually(t, "a second link", func() bool { return c.Live() && c.Epoch() == 2 })
	// It may be met again each time, so the new link alone does not clear it.
	if state := c.State(); state.Faults != 1 {
		t.Fatalf("%d faults counted, want the bug", state.Faults)
	}
}

// An update was called healthy on a link that lasted three seconds, and on
// every next one too: a version the control plane drops each time stayed.
func TestALinkHoldsOnlyOnceItLasted(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c, err := link.New(link.Options{
			ControlPlaneURL: "http://localhost", Handler: &recorder{},
			Token: func(context.Context) (string, error) { return "", nil },
		})
		if err != nil {
			t.Fatal(err)
		}
		dropped := errors.New("closed")
		for range 5 {
			c.Note(true, nil)
			time.Sleep(30 * time.Second)
			if c.State().Held {
				t.Fatal("held while it had been up for 30 seconds")
			}
			c.Note(false, dropped)
		}
		if c.State().Held {
			t.Fatal("held after five links of 30 seconds")
		}
		c.Note(true, nil)
		time.Sleep(time.Minute)
		if !c.State().Held {
			t.Fatal("not held after a minute up")
		}
		c.Note(false, dropped)
		if !c.State().Held {
			t.Fatal("a link that held was forgotten once it ended")
		}
	})
}

// hangsConnected is a handler that never gets past its link coming up.
type hangsConnected struct{ recorder }

func (*hangsConnected) Connected(ctx context.Context, _ uint64) { <-ctx.Done() }

// Such a link was up for a minute without being read once, and closed an
// update as healthy that the watch on a stuck runner was about to end.
func TestALinkIsUpOnlyOnceItIsRead(t *testing.T) {
	cp := newControlPlane(t)
	c := client(t, cp, &hangsConnected{}, "token")
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go c.Run(ctx)
	eventually(t, "the link", func() bool { return c.Epoch() == 1 && c.Live() })
	if state := c.State(); state.Up {
		t.Fatal("up while its handler hangs")
	}
	if _, serving := c.Progress(); serving {
		t.Fatal("serving while its handler hangs")
	}
}

// A try that hangs after one the network failed left the network's error in
// place, which reads as a control plane that is away.
func TestATryThatHangsIsStalled(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		tries := 0
		c, err := link.New(link.Options{
			ControlPlaneURL: "http://localhost", Handler: &recorder{}, Logger: slog.New(slog.DiscardHandler),
			Token: func(ctx context.Context) (string, error) {
				if tries++; tries == 1 {
					return "", errors.New("no network")
				}
				<-ctx.Done()
				return "", ctx.Err()
			},
			Ladder: []time.Duration{time.Second},
		})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		go c.Run(ctx)
		time.Sleep(10 * time.Second)
		if c.State().Stalled {
			t.Fatal("stalled after a few seconds")
		}
		time.Sleep(2 * time.Minute)
		if state := c.State(); !state.Stalled || state.Err == nil {
			t.Fatalf("a try two minutes old: %+v", state)
		}
	})
}
