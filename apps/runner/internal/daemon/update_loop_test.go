package daemon

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
)

func quietLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// installing is a versioned directory where every step works at once.
type installing struct {
	*heldDownload
	activated atomic.Int32
}

func (*installing) Stage(context.Context, upddomain.Artifact, string) (string, error) {
	return "staged", nil
}
func (b *installing) Activate(string) error { b.activated.Add(1); return nil }

type switchedActivity struct{ busy atomic.Bool }

func (s *switchedActivity) Snapshot(context.Context) upddomain.Activity {
	if s.busy.Load() {
		return upddomain.Activity{WorkingSessions: 1}
	}
	return upddomain.Activity{}
}

// startUpdateLoop runs the daemon's update loop on a busy host offered a newer
// release, past its health gate and its first check.
func startUpdateLoop(t *testing.T) (*Daemon, *installing, *switchedActivity) {
	t.Helper()
	bins, activity := &installing{}, &switchedActivity{}
	activity.busy.Store(true)
	app := &Daemon{Deps: Deps{Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
		Releases: offeredRelease{}, Binaries: bins, State: &memoryUpdateState{},
		Version: "1.0.0", Channel: "stable",
	})}}
	app.Updates.WaitFor(activity)
	ctx, stop := context.WithCancel(context.Background())
	t.Cleanup(stop)
	go app.updateLoop(ctx, quietLogger())
	time.Sleep(upddomain.HealthGate + time.Second)
	synctest.Wait()
	if n := bins.activated.Load(); n != 0 {
		t.Fatalf("updated %d times while a session was working", n)
	}
	return app, bins, activity
}

// Looked for only every six hours, a quiet moment is rarely found, and the
// update lands on whatever is running when the cap ends.
func TestAWaitingUpdateIsAppliedSoonAfterTheHostGoesQuiet(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		_, bins, activity := startUpdateLoop(t)

		activity.busy.Store(false)
		time.Sleep(upddomain.QuietInterval)
		synctest.Wait()
		if n := bins.activated.Load(); n != 1 {
			t.Fatalf("activated %d times, want the update applied once the host went quiet", n)
		}
	})
}

// The control plane's refusal reaches the update loop: the host is offline
// until it updates, so it neither waits for the next check nor for quiet.
func TestARunnerTheControlPlaneRefusesUpdatesAtOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		app, bins, _ := startUpdateLoop(t)

		handler := &linkHandler{daemon: app, logger: quietLogger()}
		handler.Message(context.Background(), message(t, "hint", map[string]any{"kind": "update_required", "detail": "1..2"}))
		time.Sleep(upddomain.RefusedInterval)
		synctest.Wait()
		if n := bins.activated.Load(); n != 1 {
			t.Fatalf("activated %d times, want the refused runner updated while busy", n)
		}
	})
}

type listedSessions []sessionsdomain.Session

func (l listedSessions) List() []sessionsdomain.Session { return l }

// commands is n commands from shells on the host under way.
func commands(n int) func() int { return func() int { return n } }

type attachedClients struct {
	counts map[string]int
	err    error
}

func (a attachedClients) Clients(context.Context) (map[string]int, error) { return a.counts, a.err }

func TestAHostIsQuietOnlyWithNoAgentWorkingAndNobodyAttached(t *testing.T) {
	in := func(states ...sessionsdomain.State) listedSessions {
		var sessions listedSessions
		for _, state := range states {
			sessions = append(sessions, sessionsdomain.Session{State: state})
		}
		return sessions
	}
	for name, tc := range map[string]struct {
		activity hostActivity
		quiet    bool
	}{
		"nothing running":        {hostActivity{in(), attachedClients{}, commands(0)}, true},
		"a close from a shell":   {hostActivity{in(), attachedClients{}, commands(1)}, false},
		"agents at their prompt": {hostActivity{in(sessionsdomain.StateIdle, sessionsdomain.StateDone, sessionsdomain.StateBlocked, sessionsdomain.StateStopped), attachedClients{}, commands(0)}, true},
		"an agent working":       {hostActivity{in(sessionsdomain.StateIdle, sessionsdomain.StateWorking), attachedClients{}, commands(0)}, false},
		"a session starting":     {hostActivity{in(sessionsdomain.StateStarting), attachedClients{}, commands(0)}, false},
		"a terminal attached":    {hostActivity{in(sessionsdomain.StateIdle), attachedClients{counts: map[string]int{"opp-1": 1}}, commands(0)}, false},
		"tmux does not answer":   {hostActivity{in(), attachedClients{err: errors.New("no answer")}, commands(0)}, false},
	} {
		if got := tc.activity.Snapshot(context.Background()).Quiet(); got != tc.quiet {
			t.Errorf("%s: quiet = %v, want %v", name, got, tc.quiet)
		}
	}
}

// standingLink is a link as the update loop sees it.
type standingLink struct {
	linkSender
	mu    sync.Mutex
	state link.State
}

func standing(state link.State) *standingLink { return &standingLink{state: state} }

func (l *standingLink) State() link.State {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.state
}

func (l *standingLink) Progress() (uint64, bool) { return 0, l.State().Up }

func (l *standingLink) becomes(state link.State) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.state = state
}

// An update was closed after five minutes up, with the host offline because
// the control plane did not take the new version.
func TestAnUpdateIsHealthyOnlyOnceTheRunnerConnects(t *testing.T) {
	const gate = upddomain.HealthGate + time.Second
	var (
		pending   = upddomain.State{From: "0.9.0", To: "1.0.0", Phase: upddomain.PhasePending, Attempts: 1}
		connected = link.State{Up: true, Held: true}
		away      = link.State{Err: errors.New("connection refused")}
		failing   = link.State{Err: errors.New("bug"), Faults: upddomain.MaxLinkFaults}
	)
	for name, tc := range map[string]struct {
		links []link.State
		// wanted is how many accounts are paired beyond those with a link.
		wanted int
		// later is what the first link becomes after the first look.
		later    *link.State
		want     upddomain.Phase
		attempts int
	}{
		"connected":                   {links: []link.State{connected}, want: upddomain.PhaseHealthy, attempts: 1},
		"connected, now away":         {links: []link.State{{Held: true, Err: away.Err}}, want: upddomain.PhaseHealthy, attempts: 1},
		"away, then a try that hangs": {links: []link.State{{Err: away.Err, Stalled: true}}, want: upddomain.PhasePending, attempts: 1},
		"up a moment, then dropped":   {links: []link.State{{Err: errors.New("closed")}}, want: upddomain.PhasePending},
		"up, not for long yet":        {links: []link.State{{Up: true}}, want: upddomain.PhasePending, attempts: 1},
		// Its link could not even be set up.
		"an account and no link":    {wanted: 1, want: upddomain.PhasePending, attempts: 1},
		"no account to connect for": {want: upddomain.PhaseHealthy, attempts: 1},
		"the control plane is away": {links: []link.State{away}, want: upddomain.PhasePending},
		"it connects in the end":    {links: []link.State{away}, later: &connected, want: upddomain.PhaseHealthy},
		"it fails a few times":      {links: []link.State{{Err: failing.Err, Faults: 1}}, want: upddomain.PhasePending, attempts: 1},
		"it fails every time":       {links: []link.State{failing}, want: upddomain.PhaseRolled, attempts: 1},
		"up and failing each time":  {links: []link.State{{Up: true, Faults: upddomain.MaxLinkFaults}}, want: upddomain.PhaseRolled, attempts: 1},
		"one of two connects":       {links: []link.State{failing, connected}, want: upddomain.PhaseHealthy, attempts: 1},
		// The runner ends itself soon after, and the start that follows is
		// the attempt that rolls back: these must still be counted.
		"a try that hangs": {links: []link.State{{}}, want: upddomain.PhasePending, attempts: 1},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				state := &memoryUpdateState{state: pending}
				app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
					Releases: noRelease{}, Binaries: &installing{}, State: state, Version: "1.0.0",
				})}}
				var links []*standingLink
				for i, l := range tc.links {
					links = append(links, standing(l))
					app.links.add(string(rune('a'+i)), &linkHandler{client: links[i]})
				}
				app.linksWanted.set(len(links) + tc.wanted)
				ctx, stop := context.WithCancel(t.Context())
				defer stop()
				go app.updateLoop(ctx, quietLogger())
				time.Sleep(gate)
				synctest.Wait()
				if tc.later != nil {
					if got, _ := state.Load(); got.Phase != upddomain.PhasePending {
						t.Fatalf("phase = %s before it connected", got.Phase)
					}
					links[0].becomes(*tc.later)
					time.Sleep(upddomain.UnlinkedInterval)
					synctest.Wait()
				}
				if got, _ := state.Load(); got.Phase != tc.want || got.Attempts != tc.attempts {
					t.Fatalf("%s after %d attempts, want %s after %d", got.Phase, got.Attempts, tc.want, tc.attempts)
				}
			})
		})
	}
}

// slowRelease takes its time to say that there is nothing newer.
type slowRelease struct{}

func (slowRelease) Fetch(context.Context, string) (upddomain.Release, error) {
	time.Sleep(10 * time.Second)
	return upddomain.Release{}, upddomain.ErrNoRelease
}

// Update runner pressed as the five minutes ended left the update open for
// good, and the next power cut undid a version that worked.
func TestTheHealthGateWaitsForAnUpdateBeingLookedFor(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		state := &memoryUpdateState{state: upddomain.State{From: "0.9.0", To: "1.0.0", Phase: upddomain.PhasePending, Attempts: 1}}
		app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
			Releases: slowRelease{}, Binaries: &installing{}, State: state, Version: "1.0.0",
		})}}
		app.links.add("a", &linkHandler{client: standing(link.State{Up: true, Held: true})})
		go app.updateLoop(t.Context(), quietLogger())
		time.Sleep(upddomain.HealthGate - 5*time.Second)
		_, _ = app.Updates.Apply(t.Context(), updapp.ApplyOptions{Force: true})
		time.Sleep(2 * upddomain.UnlinkedInterval)
		synctest.Wait()
		if got, _ := state.Load(); got.Phase != upddomain.PhaseHealthy {
			t.Fatalf("phase = %s", got.Phase)
		}
	})
}

// buggyRelease meets a bug the first time it is asked.
type buggyRelease struct{ asked atomic.Int32 }

func (b *buggyRelease) Fetch(context.Context, string) (upddomain.Release, error) {
	if b.asked.Add(1) == 1 {
		panic("a manifest with no version")
	}
	return upddomain.Release{}, upddomain.ErrNoRelease
}

// The loop goes on after a bug, and what it held must be free again: the
// release that fixes the bug arrives through it.
func TestABugInAnUpdateCheckDoesNotEndTheChecks(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		releases := &buggyRelease{}
		app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
			Releases: releases, Binaries: &installing{}, State: &memoryUpdateState{}, Version: "1.0.0",
		})}}
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		go crash.Keep(ctx, "updates", func(ctx context.Context) { app.updateLoop(ctx, quietLogger()) })
		time.Sleep(3 * upddomain.HealthGate)
		synctest.Wait()
		if n := releases.asked.Load(); n < 2 {
			t.Fatalf("asked %d times, want again after the bug", n)
		}
	})
}

type noRelease struct{}

func (noRelease) Fetch(context.Context, string) (upddomain.Release, error) {
	return upddomain.Release{}, upddomain.ErrNoRelease
}

// A host the control plane calls too old has no link and will get none until
// it updates: the gate it cannot pass must not keep it from updating.
func TestAnUpdateThatNeverConnectedDoesNotHoldBackTheNextOne(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		bins := &installing{}
		state := &memoryUpdateState{state: upddomain.State{From: "0.9.0", To: "1.0.0", Phase: upddomain.PhasePending, Attempts: 1}}
		app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
			Releases: offeredRelease{}, Binaries: bins, State: state, Version: "1.0.0", Channel: "stable",
		})}}
		app.links.add("a", &linkHandler{client: standing(link.State{})})
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		go app.updateLoop(ctx, quietLogger())
		time.Sleep(upddomain.HealthGate + time.Second)
		synctest.Wait()
		if bins.activated.Load() != 1 {
			t.Fatal("the newer release was not installed")
		}
	})
}

// A close from the console that is pushing a branch was cut off by the
// restart, because only commands from the host's own shells were counted.
func TestAHostIsNotQuietWhileAConsoleCommandRuns(t *testing.T) {
	d := &Daemon{links: newAccountLinks(nil)}
	h := &linkHandler{lanes: newLanes()}
	d.links.add("a", h)
	done := make(chan struct{})
	h.lanes.run("s-1", func() { <-done })
	h.lanes.run(laneHostUpdate, func() { <-done })
	activity := hostActivity{sessions: listedSessions{}, clients: attachedClients{}, commands: d.commandsUnderWay}
	if got := activity.Snapshot(t.Context()).WorkingSessions; got != 1 {
		t.Fatalf("%d under way, want the close and not the update itself", got)
	}
	close(done)
	h.lanes.running.Wait()
	if !activity.Snapshot(t.Context()).Quiet() {
		t.Fatal("still busy with every command over")
	}
}

type refusingManager struct{}

func (refusingManager) Restart(context.Context) error { return errors.New("no service manager") }

type stuckBinaries struct{ installing }

func (*stuckBinaries) Activate(string) error { return errors.New("read-only file system") }

// A rollback whose restart was refused was only logged: the version that
// cannot link ran on, and nothing asked again.
func TestAVersionThatWasRolledBackEndsEvenWhenTheRestartIsRefused(t *testing.T) {
	for name, tc := range map[string]struct {
		binaries updapp.Binaries
		ends     bool
		want     upddomain.Phase
	}{
		"the restart is refused": {binaries: &installing{}, ends: true, want: upddomain.PhaseRolled},
		// This version is then the only one there is.
		"the version before cannot be put back": {binaries: &stuckBinaries{}, want: upddomain.PhasePending},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				state := &memoryUpdateState{state: upddomain.State{
					From: "0.9.0", To: "1.0.0", Phase: upddomain.PhasePending, Attempts: 1,
				}}
				app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
					Releases: noRelease{}, Binaries: tc.binaries, State: state, Version: "1.0.0", Restarter: refusingManager{},
				})}}
				app.links.add("a", &linkHandler{client: standing(link.State{Err: errors.New("bug"), Faults: upddomain.MaxLinkFaults})})
				app.linksWanted.set(1)
				ctx, stop := context.WithCancel(t.Context())
				defer stop()
				group := lifecycle.New(quietLogger(), time.Second)
				group.Add(app.updatePart(quietLogger()))
				ended := make(chan error, 1)
				go func() { ended <- group.Run(ctx) }()
				time.Sleep(time.Hour)
				synctest.Wait()
				select {
				case err := <-ended:
					if !tc.ends || err != nil {
						t.Fatalf("the runner ended (%v), want it to run on: %v", err, !tc.ends)
					}
				default:
					if tc.ends {
						t.Fatal("the version that was rolled back still runs")
					}
				}
				if got, _ := state.Load(); got.Phase != tc.want {
					t.Fatalf("phase = %s, want %s", got.Phase, tc.want)
				}
			})
		})
	}
}
