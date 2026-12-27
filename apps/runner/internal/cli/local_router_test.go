package cli

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Whatever runs as this user can send to the socket, and a route reads what it
// is sent into memory.
func TestTheLocalRouterBoundsABody(t *testing.T) {
	router := (&App{Version: "test"}).localRouter("", slog.New(slog.NewTextHandler(io.Discard, nil)))
	body := `{"host":"` + strings.Repeat("x", 2<<20) + `"}`
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/credentials", strings.NewReader(body)))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("a body of two megabytes: %d %s", rec.Code, rec.Body)
	}
}
