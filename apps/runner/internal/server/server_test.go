package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/config"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/scopes"
	"github.com/jordiparracrespo/oppenheimer/packages/go/auth"
	"github.com/jordiparracrespo/oppenheimer/packages/go/auth/scope"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
	"github.com/jordiparracrespo/oppenheimer/packages/go/ws"
)

const bootstrap = "test-bootstrap-key-0123456789abcdef0123456789"

// build assembles the composition root, which writes its log to log.
func build(t *testing.T, extra map[string]string, log io.Writer) *Server {
	t.Helper()
	env := map[string]string{"RUNNER_BOOTSTRAP_API_KEY": bootstrap, "RUNNER_ENV": "test"}
	for k, v := range extra {
		env[k] = v
	}
	cfg, err := config.Parse(func(k string) (string, bool) { v, ok := env[k]; return v, ok })
	if err != nil {
		t.Fatal(err)
	}
	srv, err := New(context.Background(), cfg, slog.New(slog.NewTextHandler(log, nil)))
	if err != nil {
		t.Fatal(err)
	}
	return srv
}

// newTestServer starts the composition root over httptest; the *Server is
// returned for the one test that publishes on its hub.
func newTestServer(t *testing.T, extra map[string]string) (*httptest.Server, *Server) {
	t.Helper()
	srv := build(t, extra, io.Discard)
	ctx, cancel := context.WithCancel(context.Background())
	srv.Start(ctx)
	ts := httptest.NewServer(srv.Handler)
	t.Cleanup(func() {
		ts.Close()
		cancel()
		srv.Shutdown(context.Background())
	})
	return ts, srv
}

func call(t *testing.T, ts *httptest.Server, method, path, token string, body any) (*http.Response, []byte) {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req, _ := http.NewRequest(method, ts.URL+path, &buf)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := ts.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	return res, data
}

func TestHealthIsPublic(t *testing.T) {
	ts, _ := newTestServer(t, nil)
	res, body := call(t, ts, http.MethodGet, "/readyz", "", nil)
	if res.StatusCode != 200 || !strings.Contains(string(body), `"status":"ok"`) {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
	res, body = call(t, ts, http.MethodGet, "/health/capabilities", "", nil)
	if res.StatusCode != 200 || strings.Contains(string(body), "service_tokens") {
		t.Fatalf("tokens should be off without a secret: %d %s", res.StatusCode, body)
	}
}

// What a request goes through is put together in New alone: a middleware that is
// left out there fails no test of the package it comes from.
func TestEveryRequestGoesThroughTheWholeChain(t *testing.T) {
	var log bytes.Buffer
	srv := build(t, map[string]string{"RUNNER_TRUST_PROXY": "1", "RUNNER_MAX_BODY_BYTES": "64"}, &log)
	// No route of the service panics, so the chain gets one that does.
	srv.Handler.(*httpx.Router).HandleFunc("GET /panic", func(http.ResponseWriter, *http.Request) error { panic("a bug") })
	serve := func(method, path, body string) (*httptest.ResponseRecorder, string) {
		log.Reset()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+bootstrap)
		req.Header.Set("X-Forwarded-For", "203.0.113.7")
		req.Header.Set(httpx.RequestIDHeader, "req-1")
		rec := httptest.NewRecorder()
		srv.Handler.ServeHTTP(rec, req)
		return rec, log.String()
	}

	rec, logged := serve(http.MethodGet, "/healthz", "")
	for header, want := range map[string]string{
		"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Errorf("%s = %q, want %q", header, got, want)
		}
	}
	for _, want := range []string{"path=/healthz", "status=200", "ip=203.0.113.7", "correlationId=req-1"} {
		if !strings.Contains(logged, want) {
			t.Errorf("the log of a request has no %s: %s", want, logged)
		}
	}

	key := `{"name":"` + strings.Repeat("x", 64) + `","scopes":["events:read"]}`
	if rec, _ = serve(http.MethodPost, "/v1/api-keys", key); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("a body over the limit: %d %s", rec.Code, rec.Body)
	}

	rec, logged = serve(http.MethodGet, "/panic", "")
	if rec.Code != http.StatusInternalServerError || !strings.Contains(rec.Body.String(), "req-1") || !strings.Contains(logged, "correlationId=req-1") {
		t.Errorf("a panic: %d %s, logged %s", rec.Code, rec.Body, logged)
	}
}

func TestAuthAndProblems(t *testing.T) {
	ts, _ := newTestServer(t, nil)
	res, body := call(t, ts, http.MethodGet, "/v1/me", "", nil)
	if res.StatusCode != 401 || res.Header.Get("Content-Type") != problem.ContentType {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
	var doc problem.Details
	_ = json.Unmarshal(body, &doc)
	if doc.Code != "RUNNER_002" || doc.CorrelationID == "" || !strings.HasSuffix(doc.Type, "#runner_002") {
		t.Fatalf("%+v", doc)
	}
	res, _ = call(t, ts, http.MethodGet, "/v1/me", "wrong", nil)
	if res.StatusCode != 401 {
		t.Fatalf("wrong key accepted: %d", res.StatusCode)
	}
	res, body = call(t, ts, http.MethodGet, "/v1/me", bootstrap, nil)
	if res.StatusCode != 200 || !strings.Contains(string(body), `"id":"bootstrap"`) {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
}

func TestKeyLifecycleAndScopes(t *testing.T) {
	ts, _ := newTestServer(t, nil)

	// Bootstrap mints a read-only key.
	res, body := call(t, ts, http.MethodPost, "/v1/api-keys", bootstrap, map[string]any{"name": "reader", "scopes": []string{"events:read"}})
	if res.StatusCode != 201 {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
	var created struct {
		ID, Token, Prefix string
	}
	_ = json.Unmarshal(body, &created)
	if !strings.HasPrefix(created.Token, "opr_") || !strings.HasPrefix(created.Token, created.Prefix) {
		t.Fatalf("token %q prefix %q", created.Token, created.Prefix)
	}

	// The reader can see itself but neither list keys nor mint them.
	if res, _ = call(t, ts, http.MethodGet, "/v1/me", created.Token, nil); res.StatusCode != 200 {
		t.Fatalf("read: %d", res.StatusCode)
	}
	if res, _ = call(t, ts, http.MethodGet, "/v1/api-keys", created.Token, nil); res.StatusCode != 403 {
		t.Fatalf("listing keys should be forbidden: %d", res.StatusCode)
	}
	if res, _ = call(t, ts, http.MethodPost, "/v1/api-keys", created.Token, map[string]any{"name": "x", "scopes": []string{"events:read"}}); res.StatusCode != 403 {
		t.Fatalf("minting should be forbidden: %d", res.StatusCode)
	}

	// A key-writer cannot escalate beyond its own scopes.
	_, body = call(t, ts, http.MethodPost, "/v1/api-keys", bootstrap, map[string]any{"name": "minter", "scopes": []string{"keys:write"}})
	var minter struct{ Token string }
	_ = json.Unmarshal(body, &minter)
	res, body = call(t, ts, http.MethodPost, "/v1/api-keys", minter.Token, map[string]any{"name": "esc", "scopes": []string{"events:read"}})
	if res.StatusCode != 403 || !strings.Contains(string(body), "APIKEY_003") {
		t.Fatalf("escalation: %d %s", res.StatusCode, body)
	}

	// Revocation is immediate and idempotency is reported as a conflict.
	if res, _ = call(t, ts, http.MethodDelete, "/v1/api-keys/"+created.ID, bootstrap, nil); res.StatusCode != 204 {
		t.Fatalf("revoke: %d", res.StatusCode)
	}
	if res, _ = call(t, ts, http.MethodGet, "/v1/me", created.Token, nil); res.StatusCode != 401 {
		t.Fatalf("revoked key still works: %d", res.StatusCode)
	}
	if res, _ = call(t, ts, http.MethodDelete, "/v1/api-keys/"+created.ID, bootstrap, nil); res.StatusCode != 409 {
		t.Fatalf("double revoke: %d", res.StatusCode)
	}
	if res, _ = call(t, ts, http.MethodGet, "/v1/api-keys/nope", bootstrap, nil); res.StatusCode != 404 {
		t.Fatalf("missing key: %d", res.StatusCode)
	}
}

func TestServiceTokens(t *testing.T) {
	ts, _ := newTestServer(t, map[string]string{"RUNNER_JWT_SECRET": "0123456789abcdef0123456789abcdef", "RUNNER_JWT_TTL": "5m"})
	_, body := call(t, ts, http.MethodGet, "/health/capabilities", "", nil)
	if !strings.Contains(string(body), "service_tokens") {
		t.Fatalf("capability missing: %s", body)
	}
	res, body := call(t, ts, http.MethodPost, "/v1/service-tokens", bootstrap, map[string]any{"subject": "agent-7", "scopes": []string{"events:read"}})
	if res.StatusCode != 201 {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
	var tok struct{ Token string }
	_ = json.Unmarshal(body, &tok)
	res, body = call(t, ts, http.MethodGet, "/v1/me", tok.Token, nil)
	if res.StatusCode != 200 || !strings.Contains(string(body), `"kind":"service"`) {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
	if res, _ = call(t, ts, http.MethodGet, "/v1/api-keys", tok.Token, nil); res.StatusCode != 403 {
		t.Fatalf("service token over-scoped: %d", res.StatusCode)
	}
}

// The issuer and the audience of the settings have to reach the verifier. It
// asks for neither where it is given none, and then opens to every token that
// was signed with the same secret.
func TestATokenForAnotherServiceIsRefused(t *testing.T) {
	const secret = "0123456789abcdef0123456789abcdef"
	ts, _ := newTestServer(t, map[string]string{
		"RUNNER_JWT_SECRET": secret, "RUNNER_JWT_ISSUER": "runner", "RUNNER_JWT_AUDIENCE": "runners",
	})
	for name, c := range map[string]struct {
		issuer, audience string
		status           int
	}{
		"its own":          {"runner", "runners", http.StatusOK},
		"another issuer":   {"relay", "runners", http.StatusUnauthorized},
		"another audience": {"runner", "relays", http.StatusUnauthorized},
	} {
		minter, err := auth.NewJWT(auth.JWTOptions{Secret: []byte(secret), Issuer: c.issuer, Audience: c.audience})
		if err != nil {
			t.Fatal(err)
		}
		token, err := minter.Issue("agent-7", "", scope.NewSet(scopes.EventsRead), time.Minute, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		if res, body := call(t, ts, http.MethodGet, "/v1/me", token, nil); res.StatusCode != c.status {
			t.Errorf("%s: %d %s, want %d", name, res.StatusCode, body, c.status)
		}
	}
}

func TestServiceTokensDisabledIs501(t *testing.T) {
	ts, _ := newTestServer(t, nil)
	res, body := call(t, ts, http.MethodPost, "/v1/service-tokens", bootstrap, map[string]any{"subject": "a", "scopes": []string{"events:read"}})
	if res.StatusCode != 501 || !strings.Contains(string(body), "APIKEY_004") {
		t.Fatalf("%d %s", res.StatusCode, body)
	}
}

func TestEventStreamDeliversPublishedEvents(t *testing.T) {
	ts, srv := newTestServer(t, nil)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+"/v1/ws", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + bootstrap}},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var env ws.Envelope
	_ = wsjson.Read(ctx, c, &env) // hello
	_ = wsjson.Write(ctx, c, ws.Envelope{Type: ws.TypeSubscribe, ID: "s", Topics: []string{"hosts"}})
	_ = wsjson.Read(ctx, c, &env)
	if env.Type != ws.TypeSubscribed {
		t.Fatalf("subscribe: %+v", env)
	}

	srv.Hub.Publish("hosts", "host.online", map[string]string{"id": "h1"})
	if err := wsjson.Read(ctx, c, &env); err != nil {
		t.Fatal(err)
	}
	if env.Type != ws.TypeEvent || env.Topic != "hosts" || env.Event != "host.online" {
		t.Fatalf("%+v", env)
	}
}

func TestWebSocketNeedsEventsScope(t *testing.T) {
	ts, _ := newTestServer(t, nil)
	_, body := call(t, ts, http.MethodPost, "/v1/api-keys", bootstrap, map[string]any{"name": "r", "scopes": []string{"keys:read"}})
	var key struct{ Token string }
	_ = json.Unmarshal(body, &key)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+"/v1/ws", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + key.Token}},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var env ws.Envelope
	_ = wsjson.Read(ctx, c, &env)
	_ = wsjson.Write(ctx, c, ws.Envelope{Type: ws.TypeSubscribe, ID: "s", Topics: []string{"hosts"}})
	_ = wsjson.Read(ctx, c, &env)
	if env.Type != ws.TypeError || env.Error.Code != "RUNNER_003" {
		t.Fatalf("%+v", env)
	}
}
