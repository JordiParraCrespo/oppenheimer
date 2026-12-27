package app_test

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// haltingTerminals is a tmux whose next Create or NewWindow stops halfway, until
// the test lets it go on.
type haltingTerminals struct {
	*fake.Terminals
	halt chan struct{}
}

func (t *haltingTerminals) wait() {
	if t.halt != nil {
		<-t.halt
	}
}

func (t *haltingTerminals) Create(ctx context.Context, name, dir, command string, env map[string]string) error {
	t.wait()
	return t.Terminals.Create(ctx, name, dir, command, env)
}

func (t *haltingTerminals) NewWindow(ctx context.Context, name, dir, title string) (int, error) {
	t.wait()
	return t.Terminals.NewWindow(ctx, name, dir, title)
}

func newHaltingService(t *testing.T) (*app.Service, *haltingTerminals, domain.Session) {
	t.Helper()
	terminals := &haltingTerminals{Terminals: fake.NewTerminals()}
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: &memoryStore{}, Files: fake.NewFiles(), Places: fake.NewPlaces(),
		Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := (&fakeHarness{svc: svc}).create()
	if err != nil {
		t.Fatal(err)
	}
	return svc, terminals, session
}

func (h *fakeHarness) create() (domain.Session, error) {
	return h.svc.Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
	})
}

// A command changes the session as it is when the command lands, not the copy
// it read when it began: what a person chose meanwhile stays.
func TestAChoiceMadeWhileACommandRunsIsKept(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc, terminals, session := newHaltingService(t)
		terminals.halt = make(chan struct{})
		opened := make(chan error, 1)
		go func() {
			_, err := svc.OpenWindow(t.Context(), session.ID, app.WindowInput{})
			opened <- err
		}()
		synctest.Wait()
		if _, err := svc.Keep(session.ID, true); err != nil {
			t.Fatal(err)
		}
		close(terminals.halt)
		if err := <-opened; err != nil {
			t.Fatal(err)
		}
		got, err := svc.Get(session.ID)
		if err != nil {
			t.Fatal(err)
		}
		if !got.Keep {
			t.Fatal("opening a window undid the choice to keep the session")
		}
		if len(got.Windows) != 2 {
			t.Fatalf("windows = %v, want the agent's and the new one", got.Windows)
		}
	})
}

// A stop that arrives while the session restarts runs after it. Run beside
// it, it found no terminal to end, and the restart then left one running.
func TestAStopWaitsForARestartToFinish(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc, terminals, session := newHaltingService(t)
		if _, err := svc.Stop(t.Context(), session.ID); err != nil {
			t.Fatal(err)
		}
		terminals.halt = make(chan struct{})
		restarted, stopped := make(chan error, 1), make(chan error, 1)
		go func() {
			_, err := svc.Restart(t.Context(), session.ID)
			restarted <- err
		}()
		synctest.Wait()
		go func() {
			_, err := svc.Stop(t.Context(), session.ID)
			stopped <- err
		}()
		synctest.Wait()
		close(terminals.halt)
		if err := <-restarted; err != nil {
			t.Fatal(err)
		}
		if err := <-stopped; err != nil {
			t.Fatal(err)
		}
		if up, _ := terminals.Has(t.Context(), session.TmuxName()); up {
			t.Fatal("the session was stopped and its terminal still runs")
		}
	})
}

// A command waits no longer than it was given for the one before it, and one
// that gave up leaves the session to whoever comes next.
func TestACommandGivesUpWaitingWhenItsTimeRunsOut(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc, terminals, session := newHaltingService(t)
		terminals.halt = make(chan struct{})
		opened := make(chan error, 1)
		go func() {
			_, err := svc.OpenWindow(t.Context(), session.ID, app.WindowInput{})
			opened <- err
		}()
		synctest.Wait()
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		if _, err := svc.Stop(ctx, session.ID); !errors.Is(err, context.Canceled) {
			t.Fatalf("err = %v, want the wait given up", err)
		}
		close(terminals.halt)
		if err := <-opened; err != nil {
			t.Fatal(err)
		}
		if _, err := svc.Stop(t.Context(), session.ID); err != nil {
			t.Fatalf("a later stop: %v", err)
		}
	})
}

// Wiping a host does not wait for ever on one session's stuck command: the
// other sessions are closed, and the one left is an error to try again on.
func TestAWipeGoesOnPastAStuckCommand(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc, terminals, stuck := newHaltingService(t)
		other, err := (&fakeHarness{svc: svc}).create()
		if err != nil {
			t.Fatal(err)
		}
		terminals.halt = make(chan struct{})
		opened := make(chan error, 1)
		go func() {
			_, err := svc.OpenWindow(t.Context(), stuck.ID, app.WindowInput{})
			opened <- err
		}()
		synctest.Wait()

		closed, err := svc.WipeAll(t.Context())
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("err = %v, want the stuck session named as left", err)
		}
		if len(closed) != 1 || closed[0] != other.ID {
			t.Fatalf("closed = %v, want %s", closed, other.ID)
		}

		close(terminals.halt)
		<-opened
		if closed, err = svc.WipeAll(t.Context()); err != nil || len(closed) != 1 || closed[0] != stuck.ID {
			t.Fatalf("a second wipe closed %v (%v), want %s", closed, err, stuck.ID)
		}
	})
}
