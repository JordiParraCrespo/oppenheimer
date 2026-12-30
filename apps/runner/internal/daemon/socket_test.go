package daemon

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Whatever runs as this user can send to the socket, and a route reads what it
// is sent into memory.
func TestTheLocalRouterBoundsABody(t *testing.T) {
	router := (&Daemon{Deps: Deps{Version: "test"}}).LocalRouter("", slog.New(slog.DiscardHandler))
	body := `{"host":"` + strings.Repeat("x", 2<<20) + `"}`
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/credentials", strings.NewReader(body)))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("a body of two megabytes: %d %s", rec.Code, rec.Body)
	}
}
