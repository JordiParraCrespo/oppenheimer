package cli

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// dialLocal opens the desktop app's terminal on the session under test, at
// cols by rows, over the route the local socket serves.
func dialLocal(t *testing.T, pty *heldPTY, cols, rows int) (*websocket.Conn, *heldAttach) {
	t.Helper()
	h, _, terminals := newAttachHarness(t, pty, nil)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/sessions/{id}/attach", func(w http.ResponseWriter, r *http.Request) {
		_ = h.app.localAttach(w, r)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	url := fmt.Sprintf("ws%s/v1/sessions/%s/attach?window=0&cols=%d&rows=%d", strings.TrimPrefix(srv.URL, "http"), sessionUnderTest, cols, rows)
	sock, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sock.CloseNow() })
	<-terminals.entered
	return sock, terminals
}

// The desktop app's terminal is one tmux client at the size it asked for,
// writable, whose bytes cross the socket both ways and whose viewport
// follows the app's resizes; the app hanging up closes the client. A client
// left open after the hang-up would hold its size on the window for good.
func TestTheLocalTerminalCarriesOneAttachment(t *testing.T) {
	pty := newHeldPTY(false)
	pty.output = make(chan []byte, 1)
	sock, terminals := dialLocal(t, pty, 100, 30)
	if terminals.size != (sessionsapp.Size{Cols: 100, Rows: 30}) || terminals.readOnly {
		t.Fatalf("tmux was asked for %+v, read-only %v; want a writable 100x30 client", terminals.size, terminals.readOnly)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	pty.output <- []byte("$ ")
	kind, data, err := sock.Read(ctx)
	if err != nil || kind != websocket.MessageBinary || string(data) != "$ " {
		t.Fatalf("the app read %v %q (%v), want the PTY's bytes as a binary frame", kind, data, err)
	}

	if err := sock.Write(ctx, websocket.MessageBinary, []byte("ls\r")); err != nil {
		t.Fatal(err)
	}
	waitWritten(t, pty, "ls\r")

	if err := sock.Write(ctx, websocket.MessageText, []byte(`{"type":"resize","cols":120,"rows":40}`)); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		if sizes := pty.resizes(); len(sizes) == 1 && sizes[0] == (sessionsapp.Size{Cols: 120, Rows: 40}) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("resizes = %+v, want the app's 120x40", pty.resizes())
		}
		time.Sleep(time.Millisecond)
	}

	if err := sock.Close(websocket.StatusNormalClosure, ""); err != nil {
		t.Fatal(err)
	}
	deadline = time.Now().Add(2 * time.Second)
	for !pty.isClosed() {
		if time.Now().After(deadline) {
			t.Fatal("the tmux client outlived the app's hang-up")
		}
		time.Sleep(time.Millisecond)
	}
}

// A PTY that ends (the window closed, tmux went) ends the app's socket with
// a normal closure, so the app shows the terminal ended rather than hang.
func TestTheLocalTerminalClosesWhenItsPTYEnds(t *testing.T) {
	pty := newHeldPTY(false)
	sock, _ := dialLocal(t, pty, 80, 24)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	_ = pty.Close()
	_, _, err := sock.Read(ctx)
	var closed websocket.CloseError
	if !errors.As(err, &closed) || closed.Code != websocket.StatusNormalClosure || closed.Reason != "pty closed" {
		t.Fatalf("the app's read ended with %v, want a normal closure for the PTY", err)
	}
}
