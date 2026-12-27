package ws

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/jordiparracrespo/oppenheimer/packages/go/auth"
	"github.com/jordiparracrespo/oppenheimer/packages/go/auth/scope"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func TestSubscribeAndPublish(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := NewHub(logger, DefaultOptions())
	principal := &auth.Principal{ID: "k1", Kind: auth.KindAPIKey, Scopes: scope.NewSet(scope.Scope("events:read"))}

	authorize := func(_ context.Context, p *auth.Principal, topic string) error {
		if !strings.HasPrefix(topic, "jobs") {
			return problem.ErrForbidden.WithDetail("topic %s", topic)
		}
		return nil
	}
	handler := Handler(hub, &problem.Writer{}, logger, authorize)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(w, r.WithContext(auth.WithPrincipal(r.Context(), principal)))
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()

	var hello Envelope
	if err := wsjson.Read(ctx, c, &hello); err != nil || hello.Type != TypeHello {
		t.Fatalf("hello: %+v %v", hello, err)
	}

	// Forbidden topic is rejected as a whole.
	_ = wsjson.Write(ctx, c, Envelope{Type: TypeSubscribe, ID: "1", Topics: []string{"secrets"}})
	var rej Envelope
	_ = wsjson.Read(ctx, c, &rej)
	if rej.Type != TypeError || rej.ID != "1" || rej.Error.Code != "RUNNER_003" {
		t.Fatalf("expected forbidden error, got %+v", rej)
	}

	_ = wsjson.Write(ctx, c, Envelope{Type: TypeSubscribe, ID: "2", Topics: []string{"jobs"}})
	var ack Envelope
	_ = wsjson.Read(ctx, c, &ack)
	if ack.Type != TypeSubscribed || ack.ID != "2" {
		t.Fatalf("ack: %+v", ack)
	}

	hub.Publish("jobs", "job.updated", map[string]string{"id": "j1"})
	hub.Publish("other", "ignored", nil)
	var ev Envelope
	if err := wsjson.Read(ctx, c, &ev); err != nil {
		t.Fatal(err)
	}
	if ev.Type != TypeEvent || ev.Topic != "jobs" || ev.Event != "job.updated" || string(ev.Payload) != `{"id":"j1"}` {
		t.Fatalf("event: %+v", ev)
	}

	if live(hub) != 1 {
		t.Fatalf("len = %d", live(hub))
	}
	closed := make(chan error, 1)
	go func() {
		var e Envelope
		closed <- wsjson.Read(ctx, c, &e)
	}()
	hub.Close(ctx)
	if live(hub) != 0 {
		t.Fatalf("len after close = %d", live(hub))
	}
	if err := <-closed; websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Fatalf("client should see going-away, got %v", err)
	}
}

// A WebSocket must outlive the HTTP request scope: when the request context
// is cancelled (as the SIGTERM base context is on shutdown), the read loop
// must not tear the connection down before hub.Close delivers its
// going-away frame. This reproduces that ordering and asserts the client
// still sees a clean 1001.
func TestShutdownClosesGoingAwayDespiteRequestCancel(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := NewHub(logger, DefaultOptions())
	principal := &auth.Principal{ID: "k1", Kind: auth.KindAPIKey, Scopes: scope.NewSet("events:read")}
	handler := Handler(hub, &problem.Writer{}, logger, nil)

	// Each request's context is cancelled the moment the handler starts,
	// standing in for the base context dying on SIGTERM.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqCtx, cancel := context.WithCancel(auth.WithPrincipal(r.Context(), principal))
		cancel()
		handler.ServeHTTP(w, r.WithContext(reqCtx))
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()

	var hello Envelope
	if err := wsjson.Read(ctx, c, &hello); err != nil || hello.Type != TypeHello {
		t.Fatalf("hello: %+v %v", hello, err)
	}

	closed := make(chan error, 1)
	go func() {
		var e Envelope
		closed <- wsjson.Read(ctx, c, &e)
	}()
	hub.Close(ctx)
	if err := <-closed; websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Fatalf("client should see going-away 1001, got %v", err)
	}
}

// A malformed request is reported with the shared catalog's validation code,
// not a copy of it.
func TestABadSubscribeCarriesTheValidationCode(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	hub := NewHub(logger, DefaultOptions())
	defer hub.Close(context.Background())
	principal := &auth.Principal{ID: "k1", Kind: auth.KindAPIKey, Scopes: scope.NewSet("events:read")}
	handler := Handler(hub, &problem.Writer{}, logger, nil)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(w, r.WithContext(auth.WithPrincipal(r.Context(), principal)))
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var hello Envelope
	if err := wsjson.Read(ctx, c, &hello); err != nil || hello.Type != TypeHello {
		t.Fatalf("hello: %+v %v", hello, err)
	}

	for i, in := range []Envelope{
		{Type: TypeSubscribe, ID: "1"},
		{Type: "nonsense", ID: "2"},
	} {
		if err := wsjson.Write(ctx, c, in); err != nil {
			t.Fatal(err)
		}
		var rej Envelope
		if err := wsjson.Read(ctx, c, &rej); err != nil {
			t.Fatal(err)
		}
		if rej.Type != TypeError || rej.Error == nil || rej.Error.Code != problem.ErrValidation.Code {
			t.Fatalf("request %d: want a %s error, got %+v", i, problem.ErrValidation.Code, rej)
		}
	}
}

// A client that does not keep up is closed, and nobody waits for it. One that
// only lost the frames would go on with a gap it knows nothing of.
func TestASlowClientIsClosedAndHoldsNobodyUp(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	opts := DefaultOptions()
	opts.SendBuffer = 2
	opts.WriteTimeout = 30 * time.Second // of the frame that is stuck, not of the client
	hub := NewHub(logger, opts)
	principal := &auth.Principal{ID: "k1", Kind: auth.KindAPIKey, Scopes: scope.NewSet("events:read")}
	handler := Handler(hub, &problem.Writer{}, logger, nil)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(w, r.WithContext(auth.WithPrincipal(r.Context(), principal)))
	}))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var hello, ack Envelope
	_ = wsjson.Read(ctx, c, &hello)
	_ = wsjson.Write(ctx, c, Envelope{Type: TypeSubscribe, ID: "1", Topics: []string{"jobs"}})
	if err := wsjson.Read(ctx, c, &ack); err != nil || ack.Type != TypeSubscribed {
		t.Fatalf("subscribe: %+v %v", ack, err)
	}

	// The client reads nothing meanwhile, and this is more than its queue and
	// the buffers of both sockets hold.
	const frames, frameBytes = 256, 64 << 10
	published := make(chan struct{})
	go func() {
		defer close(published)
		for range frames {
			hub.Publish("jobs", "job.output", strings.Repeat("x", frameBytes))
		}
	}()
	select {
	case <-published:
	case <-ctx.Done():
		t.Fatal("a client that reads nothing held the publisher up")
	}

	c.SetReadLimit(2 * frameBytes)
	for err == nil {
		_, _, err = c.Read(ctx)
	}
	if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatalf("a client that missed frames was not closed for it: %v", err)
	}
}

func TestUnauthenticatedUpgradeIsRefused(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	handler := Handler(NewHub(logger, DefaultOptions()), &problem.Writer{}, logger, nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/ws", nil))
	if rec.Code != 401 {
		t.Fatalf("code = %d", rec.Code)
	}
}

// live is how many connections the hub holds.
func live(h *Hub) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.conns)
}
