package daemon

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	updapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/app"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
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
	epoch   atomic.Uint64
	refused int
}

func linkedAt(epoch uint64) *standingLink {
	l := &standingLink{}
	l.epoch.Store(epoch)
	return l
}

func (l *standingLink) State() link.State { return link.State{Refused: l.refused} }
func (l *standingLink) Epoch() uint64     { return l.epoch.Load() }

// An update was closed after five minutes up, with the host offline because
// the control plane did not take the new version.
func TestAnUpdateIsHealthyOnlyOnceTheRunnerConnects(t *testing.T) {
	const gate = upddomain.HealthGate + time.Second
	pending := upddomain.State{From: "0.9.0", To: "1.0.0", Phase: upddomain.PhasePending, Attempts: 1}
	for name, tc := range map[string]struct {
		links []*standingLink
		later func([]*standingLink)
		want  upddomain.Phase
	}{
		"connected":                      {links: []*standingLink{linkedAt(3)}, want: upddomain.PhaseHealthy},
		"no account to connect for":      {want: upddomain.PhaseHealthy},
		"the control plane is away":      {links: []*standingLink{{}}, want: upddomain.PhasePending},
		"it connects in the end":         {links: []*standingLink{{}}, later: func(l []*standingLink) { l[0].epoch.Store(1) }, want: upddomain.PhaseHealthy},
		"refused a few times":            {links: []*standingLink{{refused: upddomain.MaxRefusals - 1}}, want: upddomain.PhasePending},
		"refused for good":               {links: []*standingLink{{refused: upddomain.MaxRefusals}}, want: upddomain.PhaseRolled},
		"refused for one of two":         {links: []*standingLink{{refused: 9}, linkedAt(1)}, want: upddomain.PhaseHealthy},
		"one refused, one not heard yet": {links: []*standingLink{{refused: 9}, {}}, want: upddomain.PhasePending},
	} {
		t.Run(name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				state := &memoryUpdateState{state: pending}
				app := &Daemon{links: newAccountLinks(nil), Deps: Deps{Version: "1.0.0", Homes: personsHomes{}, Updates: updapp.New(updapp.Options{
					Releases: noRelease{}, Binaries: &installing{}, State: state, Version: "1.0.0",
				})}}
				for i, l := range tc.links {
					app.links.add(string(rune('a'+i)), &linkHandler{client: l})
				}
				ctx, stop := context.WithCancel(t.Context())
				defer stop()
				go app.updateLoop(ctx, quietLogger())
				time.Sleep(gate)
				synctest.Wait()
				if tc.later != nil {
					if got, _ := state.Load(); got.Phase != upddomain.PhasePending {
						t.Fatalf("phase = %s before it connected", got.Phase)
					}
					tc.later(tc.links)
					time.Sleep(upddomain.UnlinkedInterval)
					synctest.Wait()
				}
				if got, _ := state.Load(); got.Phase != tc.want {
					t.Fatalf("phase = %s, want %s", got.Phase, tc.want)
				}
			})
		})
	}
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
		app.links.add("a", &linkHandler{client: &standingLink{}})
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
