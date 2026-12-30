package daemon

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/state"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

// processOver is one runner process over dir's session map.
func processOver(t *testing.T, dir string, terminals *fake.Terminals) *Daemon {
	t.Helper()
	svc, err := sessionsapp.New(sessionsapp.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: state.New(state.Options{Dir: dir}), Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: dir},
	})
	if err != nil {
		t.Fatal(err)
	}
	return &Daemon{Deps: Deps{Paths: layout.Paths{Home: dir}, Sessions: svc}}
}

// A daemon that starts while a command is changing the sessions waits for it,
// and then has what the command wrote.
// Breaks if the daemon keeps the copy it loaded first, which lacks a session
// the command made.
func TestADaemonWaitsForACommandAndReadsWhatItWrote(t *testing.T) {
	dir, terminals := t.TempDir(), fake.NewTerminals()
	starting, command := processOver(t, dir, terminals), processOver(t, dir, terminals)
	synctest.Test(t, func(t *testing.T) {
		finished, err := filelock.Acquire(t.Context(), command.Paths.SessionsLock())
		if err != nil {
			t.Fatal(err)
		}
		held := make(chan func(), 1)
		go func() {
			release, err := starting.holdSessions(t.Context(), slog.New(slog.DiscardHandler))
			if err != nil {
				t.Error(err)
			}
			held <- release
		}()
		time.Sleep(time.Minute)
		if len(held) > 0 {
			t.Fatal("the daemon took the sessions from a command at work")
		}
		made, err := command.Sessions.Create(t.Context(), sessionsapp.CreateInput{
			Repo: "acme/web", Remote: "https://github.test/acme/web.git", BaseBranch: "main", Agent: sessionsdomain.AgentClaude,
		})
		if err != nil {
			t.Fatal(err)
		}
		finished()

		release := <-held
		defer release()
		if _, err := starting.Sessions.Get(made.ID); err != nil {
			t.Errorf("the daemon does not have the session the command made: %v", err)
		}
		if !filelock.Held(starting.Paths.SessionsLock()) {
			t.Error("the daemon does not hold the sessions while it runs")
		}
	})
}

// A close goes on after the command that asked for it is gone: an agent that
// closes its own session dies with its terminal, before the worktree goes.
func TestACloseOutlivesTheCommandThatAskedForIt(t *testing.T) {
	d := processOver(t, t.TempDir(), fake.NewTerminals())
	d.Children = sessionsapp.NewChildren(sessionsapp.ChildrenOptions{Sessions: d.Sessions, Terminals: fake.NewTerminals()})
	session, err := d.Sessions.Create(t.Context(), sessionsapp.CreateInput{
		Repo: "acme/web", Remote: "https://github.test/acme/web.git", BaseBranch: "main", Agent: sessionsdomain.AgentClaude,
	})
	if err != nil {
		t.Fatal(err)
	}
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	w := httptest.NewRecorder()
	d.LocalRouter("", slog.New(slog.DiscardHandler)).ServeHTTP(w, httptest.NewRequestWithContext(gone,
		http.MethodPost, "/v1/sessions/"+session.ID+"/close", strings.NewReader(`{"push":true}`)))
	if got, err := d.Sessions.Get(session.ID); err != nil || got.State != sessionsdomain.StateClosed {
		t.Errorf("the session is %q, %v; want closed. The daemon answered %d %s", got.State, err, w.Code, w.Body)
	}
}

// `runner unpair --force` ends its own account's sessions through the daemon,
// and no other account's.
func TestEndingAnAccountsSessionsLeavesTheOthers(t *testing.T) {
	d := processOver(t, t.TempDir(), fake.NewTerminals())
	d.Children = sessionsapp.NewChildren(sessionsapp.ChildrenOptions{Sessions: d.Sessions, Terminals: fake.NewTerminals()})
	open := func(account string) sessionsdomain.Session {
		session, err := d.Sessions.Create(t.Context(), sessionsapp.CreateInput{
			Repo: "acme/web", Remote: "https://github.test/acme/web.git", BaseBranch: "main",
			Agent: sessionsdomain.AgentClaude, Owner: account,
		})
		if err != nil {
			t.Fatal(err)
		}
		return session
	}
	theirs, others := open("leaving"), open("staying")
	w := httptest.NewRecorder()
	d.LocalRouter("", slog.New(slog.DiscardHandler)).ServeHTTP(w, httptest.NewRequestWithContext(t.Context(),
		http.MethodPost, "/v1/sessions/end", strings.NewReader(`{"account":"leaving"}`)))
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), theirs.TmuxName()) {
		t.Errorf("the daemon answered %d %s, want it to name %s", w.Code, w.Body, theirs.TmuxName())
	}
	if got, _ := d.Sessions.Get(theirs.ID); got.State.Live() {
		t.Error("the account's session is still running")
	}
	if got, _ := d.Sessions.Get(others.ID); !got.State.Live() {
		t.Error("another account's session was ended")
	}
}
