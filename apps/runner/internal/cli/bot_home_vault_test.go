package cli

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func vaultAt(server *httptest.Server) homeVault {
	return homeVault{
		origin:    func() (string, error) { return server.URL, nil },
		bootToken: func(context.Context) (string, error) { return "assertion", nil },
		version:   "test",
		client:    server.Client(),
	}
}

// A home's bundle goes up under the host's assertion and comes back whole:
// breaking either half leaves a moved home starting over.
func TestAHomesBundleIsKeptAndFetchedBackUnderTheHostsAssertion(t *testing.T) {
	var kept []byte
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/hosts/self/bots/bot-1/home" || r.Header.Get("Authorization") != "Bearer assertion" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		switch r.Method {
		case http.MethodPut:
			kept, _ = io.ReadAll(r.Body)
			w.WriteHeader(http.StatusNoContent)
		case http.MethodGet:
			if kept == nil {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			_, _ = w.Write(kept)
		}
	}))
	defer server.Close()
	vault, dir := vaultAt(server), t.TempDir()
	ctx := context.Background()

	if got, err := vault.Get(ctx, "bot-1", filepath.Join(dir, "none")); err != nil || got {
		t.Fatalf("with nothing kept Get answered %v, %v; want false, nil", got, err)
	}
	sent := filepath.Join(dir, "sent.bundle")
	if err := os.WriteFile(sent, []byte("bundle bytes"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := vault.Put(ctx, "bot-1", sent); err != nil {
		t.Fatalf("Put: %v", err)
	}
	back := filepath.Join(dir, "back.bundle")
	if got, err := vault.Get(ctx, "bot-1", back); err != nil || !got {
		t.Fatalf("Get answered %v, %v; want true, nil", got, err)
	}
	if data, _ := os.ReadFile(back); !bytes.Equal(data, []byte("bundle bytes")) {
		t.Fatalf("fetched %q, want what was kept", data)
	}
}

// A control plane that refuses is an error, never "nothing kept": a home
// with history elsewhere must not start over here.
func TestARefusedFetchIsNotTakenForNoHome(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()
	if got, err := vaultAt(server).Get(context.Background(), "bot-1", filepath.Join(t.TempDir(), "b")); err == nil || got {
		t.Fatalf("Get answered %v, %v; want an error", got, err)
	}
}
