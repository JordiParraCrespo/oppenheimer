package daemon

import (
	"context"
	"sync/atomic"
	"time"
)

// The service manager starts a runner that ended, and knows nothing of one
// that is alive and does nothing. Such a host is offline until somebody
// restarts it by hand, so a runner that is stuck ends itself.
const (
	hangLook = 30 * time.Second
	// hungAfter is how many looks in a row must find nothing moved: five
	// minutes, several times what the slowest bounded step takes. Looks are
	// counted, not time, so a laptop that slept is not a runner that hung.
	hungAfter = 10
)

// startStage is how far the start got.
type startStage struct{ waiting, started atomic.Bool }

// wait runs a step that takes as long as somebody else needs, which is not
// this process being stuck.
func (s *startStage) wait(step func()) {
	s.waiting.Store(true)
	defer s.waiting.Store(false)
	step()
}

func (s *startStage) done() { s.started.Store(true) }

// wantedLinks is how many accounts should have a link: unknown until the
// registry was read once.
type wantedLinks struct {
	known atomic.Bool
	n     atomic.Int64
}

// none reports whether the registry was read and holds no account.
func (w *wantedLinks) none() bool { return w.known.Load() && w.n.Load() == 0 }

func (w *wantedLinks) set(n int) {
	w.n.Store(int64(n))
	w.known.Store(true)
}

// standstill counts looks at something that should move.
type standstill struct {
	last uint64
	same int
}

// look reports whether progress has stood still for hungAfter looks in which
// it was due to move.
func (s *standstill) look(due bool, progress uint64) bool {
	if !due || progress != s.last {
		s.last, s.same = progress, 0
		return false
	}
	s.same++
	return s.same >= hungAfter
}

// hangWatch is what the watch saw so far.
type hangWatch struct {
	start, links, sessions standstill
}

// sight is one look at the daemon.
type sight struct {
	// waiting is a start held up by somebody else's command.
	waiting, started bool
	// serving is a link that is up, and alone a host with no account to have
	// one for.
	serving, alone bool
	// steps is what the links' clients did so far.
	steps uint64
	// answers is how many times the sessions answered.
	answers uint64
}

// look says what is stuck, and nothing while nothing is.
func (w *hangWatch) look(now sight) string {
	// Each is looked at every time, so none misses a look because another is
	// stuck. A start has no progress to show: it is over, or it is not.
	starting := w.start.look(!now.started && !now.waiting && !now.serving, 0)
	linking := w.links.look(now.started && !now.serving && !now.alone, now.steps)
	answering := w.sessions.look(now.started, now.answers)
	switch {
	case starting:
		return "it did not finish starting"
	case linking:
		return "no link to the control plane is up and none is being tried"
	case answering:
		return "its sessions do not answer"
	}
	return ""
}

// watchHangs ends the process when it is stuck, until ctx ends. It panics
// rather than exits: the runtime then writes what every goroutine was at beside
// the log, the next start names it, `runner doctor` shows it, and a new version
// that hangs is rolled back as one that crashes is.
func (d *Daemon) watchHangs(ctx context.Context) {
	var answers atomic.Uint64
	var asking atomic.Bool
	ask := func() {
		defer asking.Store(false)
		d.Sessions.List()
		answers.Add(1)
	}
	go func() {
		watch := hangWatch{}
		ticker := time.NewTicker(hangLook)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
			steps, serving := d.links.progress()
			if stuck := watch.look(sight{
				waiting: d.starting.waiting.Load(), started: d.starting.started.Load(),
				serving: serving, alone: d.linksWanted.none(),
				steps: steps, answers: answers.Load(),
			}); stuck != "" {
				panic("the runner was stuck and ended itself to be started again: " + stuck)
			}
			if asking.CompareAndSwap(false, true) {
				go ask()
			}
		}
	}()
}
