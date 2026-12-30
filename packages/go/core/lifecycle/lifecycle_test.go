package lifecycle

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

var errBoom = errors.New("boom")

type journal struct {
	mu    sync.Mutex
	lines []string
}

func (j *journal) add(line string) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.lines = append(j.lines, line)
}

func (j *journal) want(t *testing.T, want ...string) {
	t.Helper()
	j.mu.Lock()
	defer j.mu.Unlock()
	if !slices.Equal(j.lines, want) {
		t.Fatalf("got %v, want %v", j.lines, want)
	}
}

// part writes down each of its steps.
func (j *journal) part(name string) Part {
	return Part{
		Name:  name,
		Start: func(context.Context) error { j.add("start " + name); return nil },
		Run:   func(ctx context.Context) error { <-ctx.Done(); j.add("end " + name); return nil },
		Stop:  func(context.Context) error { j.add("stop " + name); return nil },
	}
}

func group(parts ...Part) *Group {
	g := New(slog.New(slog.DiscardHandler), time.Second)
	g.Add(parts...)
	return g
}

// A store closed while what writes to it still runs loses the last write.
func TestAPartStopsOnlyAfterEverythingStartedAfterIt(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		if err := group(j.part("store"), j.part("writer")).Run(ctx); err != nil {
			t.Fatal(err)
		}
		j.want(t, "start store", "start writer", "end writer", "stop writer", "end store", "stop store")
	})
}

func TestACriticalPartThatFailsStopsTheRest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		server := Part{Name: "server", Critical: true, Run: func(context.Context) error {
			time.Sleep(time.Hour)
			return errBoom
		}}
		err := group(j.part("store"), server).Run(t.Context())
		if !errors.Is(err, errBoom) || !strings.Contains(err.Error(), "server") {
			t.Fatalf("got %v", err)
		}
		j.want(t, "start store", "end store", "stop store")
	})
}

// A scope whose one reason to exist is over must not idle on.
func TestACriticalPartThatIsDoneEndsTheGroupWithNoError(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		link := Part{Name: "link", Critical: true, Run: func(context.Context) error { return nil }}
		if err := group(j.part("store"), link).Run(t.Context()); err != nil {
			t.Fatal(err)
		}
		j.want(t, "start store", "end store", "stop store")
	})
}

func TestACriticalPartThatDoesNotStartLeavesNothingRunning(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		socket := Part{
			Name: "socket", Critical: true,
			Start: func(context.Context) error { return errBoom },
			Stop:  func(context.Context) error { j.add("stop socket"); return nil },
		}
		err := group(j.part("store"), socket, j.part("later")).Run(t.Context())
		if !errors.Is(err, errBoom) {
			t.Fatalf("got %v", err)
		}
		j.want(t, "start store", "end store", "stop store")
	})
}

func TestAPartThatIsNotCriticalFailsAlone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		began := time.Now()
		err := group(
			Part{Name: "unstarted", Start: func(context.Context) error { return errBoom }},
			Part{Name: "failed", Run: func(context.Context) error { return errBoom }},
			j.part("store"),
		).Run(ctx)
		if err != nil || time.Since(began) != time.Minute {
			t.Fatalf("stopped after %s with %v", time.Since(began), err)
		}
		j.want(t, "start store", "end store", "stop store")
	})
}

// The service manager kills what does not stop, and a killed process says
// nothing: the error is the only word on what hung.
func TestAPartThatWillNotStopIsNamed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		release := make(chan struct{})
		stuck := Part{Name: "stuck", Run: func(context.Context) error { <-release; return nil }}
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		began := time.Now()
		err := group(j.part("store"), stuck).Run(ctx)
		if err == nil || !strings.Contains(err.Error(), "stuck did not stop within 1s; not waited for: store") {
			t.Fatalf("got %v", err)
		}
		if took := time.Since(began); took != time.Minute+time.Second {
			t.Fatalf("took %s", took)
		}
		close(release)
		synctest.Wait()
		j.want(t, "start store", "end store", "stop store")
	})
}

func TestAStopAskedForWhileStartingIsNotAFailure(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		j := &journal{}
		ctx, cancel := context.WithCancel(t.Context())
		slow := Part{Name: "slow", Critical: true, Start: func(ctx context.Context) error {
			cancel()
			return ctx.Err()
		}}
		if err := group(j.part("store"), slow, j.part("later")).Run(ctx); err != nil {
			t.Fatal(err)
		}
		j.want(t, "start store", "end store", "stop store")
	})
}

// One session that trips a bug in the loop reading them all ended the process,
// and with it every terminal open on the host.
func TestAPartThatPanicsRunsAgainBesideTheRest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		j, runs := &journal{}, 0
		loop := Part{Name: "loop", Critical: true, Run: func(ctx context.Context) error {
			if runs++; runs == 1 {
				panic("a session with no screen")
			}
			<-ctx.Done()
			return nil
		}}
		if err := group(j.part("server"), loop).Run(ctx); err != nil {
			t.Fatal(err)
		}
		if runs != 2 {
			t.Fatalf("ran %d times, want once more after the panic", runs)
		}
		j.want(t, "start server", "end server", "stop server")
	})
}
