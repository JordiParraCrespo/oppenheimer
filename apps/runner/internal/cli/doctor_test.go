package cli

import (
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/doctor"
)

// What breaks this: what is broken in the runner's own folder stopping the
// doctor before it says so, or a runner that cannot start reported as one that
// only has to be started.
func TestTheDoctorTellsAHomeARunnerCannotStartIn(t *testing.T) {
	for name, c := range map[string]struct {
		// broken is made a folder where a file belongs, or a file where a
		// folder does, which stops even root.
		broken string
		folder bool
		want   []string
	}{
		"the sessions":  {"state/sessions", false, []string{doctor.CannotStart.Code, doctor.HomeShut.Code}},
		"tmux's config": {"tmux.conf", true, []string{doctor.CannotStart.Code}},
		"its binaries":  {"bin", false, []string{doctor.CannotStart.Code}},
	} {
		t.Run(name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("RUNNER_HOME", home)
			t.Setenv("RUNNER_WORKSPACES", filepath.Join(home, "work"))
			path := filepath.Join(home, c.broken)
			if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
				t.Fatal(err)
			}
			err := os.WriteFile(path, nil, 0o600)
			if c.folder {
				err = errors.Join(os.Remove(path), os.Mkdir(path, 0o700))
			}
			if err != nil {
				t.Fatal(err)
			}
			var out strings.Builder
			healthy, err := Doctor(t.Context(), "1.2.3", &out, DoctorOptions{JSON: true, Report: ""})
			if err != nil || healthy {
				t.Fatalf("healthy %v, err %v", healthy, err)
			}
			for _, code := range c.want {
				if !strings.Contains(out.String(), code) {
					t.Errorf("no %s in\n%s", code, out.String())
				}
			}
		})
	}
}

// What breaks this: a session's damaged file called fine by the doctor of a
// host with no runner to have set it aside.
func TestTheDoctorTellsADamagedSessionWithNoRunner(t *testing.T) {
	app := doctorHome(t, nil)
	sessions := filepath.Join(app.Paths.State(), "sessions")
	if err := os.MkdirAll(sessions, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sessions, "s-1.json"), []byte("{bad"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, finding := range app.examine(t.Context()).Findings {
		if finding.Code == doctor.SessionsDamaged.Code {
			return
		}
	}
	t.Fatal("the damaged file is not told")
}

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
	app, err := newForDoctor("1.2.3")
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

// What breaks this: a doctor that hangs on the lock it is asked about.
func TestWhatHangsIsGivenUpOn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		hung := make(chan struct{})
		defer close(hung)
		_, err := within(t.Context(), startPatience, func() (*App, error) { <-hung; return nil, nil })
		if !errors.Is(err, errHung) {
			t.Fatalf("what never ended ended with %v", err)
		}
	})
}

// What breaks this: a home on a network disk that is gone holding the doctor
// for ever, before the first check and its limit. A pipe nobody writes to
// blocks its reader the same way.
func TestAHomeThatDoesNotAnswerIsTold(t *testing.T) {
	home := t.TempDir()
	t.Setenv("RUNNER_HOME", home)
	if err := syscall.Mkfifo(filepath.Join(home, "config.json"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, report, err := look(t.Context(), "test", 50*time.Millisecond)
	if err != nil || a != nil || len(report.Findings) != 1 || report.Findings[0].Code != doctor.HomeShut.Code {
		t.Fatalf("found %+v, %v", report.Findings, err)
	}
	file := filepath.Join(t.TempDir(), "report.txt")
	if err := writeReport(t.Context(), a, file, report); err != nil {
		t.Fatal(err)
	}
	if text, _ := os.ReadFile(file); !strings.Contains(string(text), doctor.HomeShut.Code) {
		t.Fatalf("the report says %q", text)
	}
}
