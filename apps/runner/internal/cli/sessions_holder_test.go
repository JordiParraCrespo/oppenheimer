package cli_test

import (
	"bytes"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/cli"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// serveSocket answers app's local socket with handler, in a home short enough
// for a socket's path.
func serveSocket(t *testing.T, app *cli.App, handler http.Handler) {
	t.Helper()
	home, err := os.MkdirTemp("/tmp", "opp")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(home) })
	app.Paths.Home = home
	if err := os.MkdirAll(app.Paths.Run(), 0o700); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("unix", app.Paths.Socket())
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: handler} //nolint:gosec // a test server on a private socket
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
}

// With a process holding the sessions and no socket to ask, a command changes
// nothing: it waits, and says so when its time runs out. A listing does not
// wait.
func TestACommandDoesNotChangeSessionsAnotherProcessHolds(t *testing.T) {
	terminals := fake.NewTerminals()
	app, _ := hostApp(t, terminals, fake.NewWorktrees())
	session := openSession(t, app)
	release, err := filelock.Acquire(t.Context(), app.Paths.SessionsLock())
	if err != nil {
		t.Fatal(err)
	}
	defer release()

	synctest.Test(t, func(t *testing.T) {
		began := time.Now()
		err := app.CloseSession(t.Context(), io.Discard, session.ID, cli.CloseSessionOptions{NoPush: true})
		if err == nil || !strings.Contains(err.Error(), "another runner process") {
			t.Errorf("close answered %v, want it to name the other process", err)
		}
		if waited := time.Since(began); waited < 30*time.Second {
			t.Errorf("close gave up after %s: a daemon that is starting takes longer", waited)
		}
	})
	if up, _ := terminals.Has(t.Context(), session.TmuxName()); !up {
		t.Error("the session was ended by a process that did not hold it")
	}

	var out bytes.Buffer
	if err := app.ListSessions(t.Context(), &out); err != nil || !strings.Contains(out.String(), session.ID) {
		t.Errorf("ls answered %v and printed:\n%s", err, &out)
	}
}

// A command that finds no daemon works on the sessions as they are on disk
// when its turn comes, not as they were when it started, and lets go of them
// when it is done.
func TestACommandReadsWhatTheLastHolderWrote(t *testing.T) {
	app, _ := hostApp(t, fake.NewTerminals(), fake.NewWorktrees())
	dir := t.TempDir()
	process := func() *sessionsapp.Service {
		svc, err := sessionsapp.New(sessionsapp.Options{
			Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
			Store: state.New(state.Options{Dir: dir}), Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: dir},
		})
		if err != nil {
			t.Fatal(err)
		}
		return svc
	}
	app.Sessions = process()
	made, err := process().Create(t.Context(), sessionsapp.CreateInput{
		Repo: "a/b", Remote: "https://github.test/a/b.git", BaseBranch: "main", Agent: sessionsdomain.AgentClaude,
	})
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := app.CloseSession(t.Context(), &out, made.ID, cli.CloseSessionOptions{}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "pushed") {
		t.Errorf("close did not find the session made since the command started, and printed %q", &out)
	}
	if filelock.Held(app.Paths.SessionsLock()) {
		t.Error("the command kept the sessions' lock after it finished")
	}
}

// A daemon of a version without these routes is asked first and refuses: the
// command says to restart it, rather than work beside it.
func TestACommandSaysTheRunningDaemonIsAnotherVersion(t *testing.T) {
	app, _ := hostApp(t, fake.NewTerminals(), fake.NewWorktrees())
	session := openSession(t, app)
	older := httpx.NewRouter(&problem.Writer{Logger: slog.New(slog.DiscardHandler)})
	older.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	older.HandleFunc("GET /v1/sessions", func(w http.ResponseWriter, _ *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": []any{}})
	})
	serveSocket(t, app, older)

	for name, err := range map[string]error{
		"close":  app.CloseSession(t.Context(), io.Discard, session.ID, cli.CloseSessionOptions{}),
		"create": app.CreateSession(t.Context(), io.Discard, cli.CreateSessionOptions{Repo: "a/b", Base: "main"}),
	} {
		if err == nil || !strings.Contains(err.Error(), "another version") {
			t.Errorf("%s answered %v, want it to say the running one is another version", name, err)
		}
	}
	if got, _ := app.Sessions.Get(session.ID); !got.State.Live() {
		t.Error("the session was closed beside the daemon that holds it")
	}
}

// An unset `$ID` is not a session, and is not asked of the daemon, whose
// routes read it as another path.
func TestACommandRefusesWhatIsNoSessionsID(t *testing.T) {
	app, _ := hostApp(t, fake.NewTerminals(), fake.NewWorktrees())
	for _, id := range []string{"", ".", ".."} {
		for name, err := range map[string]error{
			"close":   app.CloseSession(t.Context(), io.Discard, id, cli.CloseSessionOptions{}),
			"restart": app.RestartSession(t.Context(), io.Discard, id),
			"window":  app.OpenWindow(t.Context(), io.Discard, id),
		} {
			if err == nil || !strings.Contains(err.Error(), "is not a session's id") {
				t.Errorf("%s %q answered %v", name, id, err)
			}
		}
	}
}

// A close that drops the work it could not push says so. Regresses if it says
// "pushed" whatever the push did: the branch is then on no remote, its
// worktree is gone, and the person was told otherwise.
func TestAForcedCloseSaysTheBranchCouldNotBePushed(t *testing.T) {
	worktrees := fake.NewWorktrees()
	app, _ := hostApp(t, fake.NewTerminals(), worktrees)
	session := openSession(t, app)
	worktrees.PushErr = errors.New("no ssh")
	var out bytes.Buffer
	if err := app.CloseSession(t.Context(), &out, session.ID, cli.CloseSessionOptions{Force: true}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "could not be pushed") {
		t.Fatalf("said %q", out.String())
	}
}
