package httpx

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func newTestRouter() *Router {
	return NewRouter(&problem.Writer{})
}

func TestRouterWritesProblems(t *testing.T) {
	r := newTestRouter()
	r.Use(RequestID())
	r.HandleFunc("GET /boom", func(w http.ResponseWriter, req *http.Request) error {
		return problem.ErrNotFound.WithDetail("nope")
	})
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/boom", nil))
	if rec.Code != 404 || rec.Header().Get("Content-Type") != problem.ContentType {
		t.Fatalf("code=%d ct=%q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if rec.Header().Get(RequestIDHeader) == "" {
		t.Fatal("request id not echoed")
	}
}

func TestUnmatchedRoutesAreProblems(t *testing.T) {
	r := newTestRouter()
	r.Use(RequestID())
	r.HandleFunc("GET /only-get", func(w http.ResponseWriter, req *http.Request) error { return WriteJSON(w, http.StatusOK, nil) })

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/missing", nil))
	if rec.Code != 404 || rec.Header().Get("Content-Type") != problem.ContentType || rec.Header().Get(RequestIDHeader) == "" {
		t.Fatalf("404: code=%d ct=%q id=%q", rec.Code, rec.Header().Get("Content-Type"), rec.Header().Get(RequestIDHeader))
	}
	if !strings.Contains(rec.Body.String(), `"code":"RUNNER_004"`) {
		t.Fatalf("404 body: %s", rec.Body.String())
	}

	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/only-get", nil))
	if rec.Code != 405 || rec.Header().Get("Allow") != "GET, HEAD" || rec.Header().Get("Content-Type") != problem.ContentType {
		t.Fatalf("405: code=%d allow=%q ct=%q", rec.Code, rec.Header().Get("Allow"), rec.Header().Get("Content-Type"))
	}
	if !strings.Contains(rec.Body.String(), `"status":405`) || !strings.Contains(rec.Body.String(), `"type":"about:blank"`) {
		t.Fatalf("405 body: %s", rec.Body.String())
	}
}

func TestDecodeJSONRejectsUnknownFields(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"name":"x","extra":1}`))
	req.Header.Set("Content-Type", "application/json")
	var body struct {
		Name string `json:"name"`
	}
	err := DecodeJSON(req, &body)
	var pe *problem.Error
	if !errors.As(err, &pe) || pe.Status != 400 {
		t.Fatalf("expected 400 problem, got %v", err)
	}
}

func TestRecover(t *testing.T) {
	r := newTestRouter()
	r.Use(Recover(&problem.Writer{}, discardLogger()))
	r.Handle("GET /panic", http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { panic("x") }))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/panic", nil))
	if rec.Code != 500 {
		t.Fatalf("code = %d", rec.Code)
	}
}

func TestServeAcceptsAProvidedListener(t *testing.T) {
	// A host agent opens no TCP port: it serves a 0600 Unix socket that only
	// its own user can reach.
	//
	// Not `t.TempDir()`: it builds the directory name out of the test's, and a
	// socket path is capped at 104 bytes on macOS (108 on Linux), past which
	// `net.Listen` fails with a bare `bind: invalid argument`.
	dir, err := os.MkdirTemp("", "opp")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	socket := filepath.Join(dir, "runner.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(socket, 0o600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- Serve(ctx, slog.New(slog.NewTextHandler(io.Discard, nil)),
			ServerOptions{Listener: listener, ShutdownTimeout: time.Second},
			http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) }))
	}()

	client := &http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
	}}
	resp, err := client.Get("http://runner/")
	if err != nil {
		t.Fatalf("get over the socket: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if string(body) != "ok" {
		t.Fatalf("body = %q", body)
	}

	cancel()
	if err := <-done; err != nil {
		t.Fatalf("serve: %v", err)
	}
}
