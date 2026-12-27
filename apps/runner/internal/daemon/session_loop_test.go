package daemon

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A runner that restarts, as every update does, takes its sessions back with
// their state unknown: the loop looks at them as it starts, not an interval
// later.
func TestTheLoopLooksAtAdoptedSessionsAsItStarts(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(context.Background())
		terminals := fake.NewTerminals()
		svc, err := sessionsapp.New(sessionsapp.Options{
			Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
			Places: fake.NewPlaces(), Layout: sessionsdomain.Layout{Root: "/home/jordi/oppenheimer"},
		})
		if err != nil {
			t.Fatal(err)
		}
		session, err := svc.Create(ctx, sessionsapp.CreateInput{Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: sessionsdomain.AgentClaude})
		if err != nil {
			t.Fatal(err)
		}
		_ = terminals.SendKeys(ctx, session.Target(0), "❯ \n")
		if _, err := svc.Adopt(ctx); err != nil {
			t.Fatal(err)
		}

		done := make(chan struct{})
		go func() {
			defer close(done)
			(&Daemon{Deps: Deps{Homes: personsHomes{}, Sessions: svc}}).sessionLoop(ctx, slog.New(slog.NewTextHandler(io.Discard, nil)))
		}()
		synctest.Wait()
		if got, err := svc.Get(session.ID); err != nil || got.State != sessionsdomain.StateIdle {
			t.Errorf("as the loop starts the session reads %s (%v), want idle", got.State, err)
		}
		stop()
		<-done
	})
}

// The person is told an agent waits on them at its block's second report, so
// the loop looks again when that report is due, not a whole interval on; with
// none due it keeps the slow interval, and it never spins faster than a second.
func TestTheLoopLooksAgainWhenABlockIsDueToBeConfirmed(t *testing.T) {
	for _, tc := range []struct {
		name    string
		due     time.Duration
		pending bool
		want    time.Duration
	}{
		{"a block due in 2 s", 2 * time.Second, true, 2 * time.Second},
		{"a block already due", 0, true, time.Second},
		{"a block due after the interval", time.Minute, true, sessionLoopInterval},
		{"nothing to confirm", 0, false, sessionLoopInterval},
	} {
		if got := nextSessionLook(tc.due, tc.pending); got != tc.want {
			t.Errorf("%s: next look in %s, want %s", tc.name, got, tc.want)
		}
	}
}
