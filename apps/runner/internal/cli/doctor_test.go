package cli

import (
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/doctor"
)

// doctorHome is a runner home whose socket handler answers; nil is no runner.
func doctorHome(t *testing.T, handler http.Handler) *App {
	t.Helper()
	// Short: a unix socket's path has about a hundred bytes.
	home, err := os.MkdirTemp("", "doc")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(home) })
	t.Setenv("RUNNER_HOME", home)
	t.Setenv("RUNNER_WORKSPACES", filepath.Join(home, "work"))
	app, err := New("1.2.3")
	if err != nil {
		t.Fatal(err)
	}
	if handler == nil {
		return app
	}
	listener, err := net.Listen("unix", app.Paths.Socket())
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: handler} //nolint:gosec // a test server on a private socket
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return app
}

// What breaks this: the one command for a host that is broken needing the
// runner that is broken, or blaming an older runner for being down.
func TestTheDoctorAnswersWithoutARunnerThatCan(t *testing.T) {
	old := http.NewServeMux()
	old.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("{}")) })
	for name, c := range map[string]struct {
		handler http.Handler
		want    string
	}{
		"none":     {nil, doctor.RunnerDown.Code},
		"an older": {old, doctor.RunnerOutdated.Code},
	} {
		t.Run(name, func(t *testing.T) {
			report := doctorHome(t, c.handler).examine(t.Context())
			if report.Running || report.Findings[0].Code != c.want {
				t.Fatalf("found %+v first, want %s", report.Findings[0], c.want)
			}
			if len(report.Findings) < 7 {
				t.Fatalf("made only %d checks", len(report.Findings))
			}
		})
	}
}
