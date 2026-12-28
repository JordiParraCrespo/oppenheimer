package daemon

import (
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// lanes runs work off the link's read loop, one queue per session: commands
// for one session run one at a time in the order they arrived, commands for
// different sessions side by side.
//
// A create is the first command in its session's lane, so an input or a stop
// sent right after it waits for the session instead of finding none, and a
// create the control plane redelivers after a reconnect runs once the first
// has ended — finding the session it made, or taking over what it left.
//
// An attach is **not** queued here. It needs the session's tmux name and
// nothing else, and that exists long before the create lands; it waits on the
// session's own pane instead (`Service.Attach`), so a reader is not made to
// sit out a clone their terminal does not depend on.
// The read loop itself never waits: pongs and the `credentials.grant` a
// private clone is waiting on arrive on it.
//
// Unpairing closes them and waits for what is running to return before the
// sessions are stopped (see unpaired).
type lanes struct {
	mu sync.Mutex
	// closed drops work arriving after the host was unpaired.
	closed bool
	// running counts the lanes with a goroutine draining them.
	running sync.WaitGroup
	// queues holds the waiting work of each busy lane. A key is present
	// exactly while its lane has a goroutine draining it.
	queues map[string][]laneJob
}

// laneJob is one piece of work, and what to do instead when it is dropped
// (nil for nothing).
type laneJob struct{ run, dropped func() }

func newLanes() *lanes { return &lanes{queues: map[string][]laneJob{}} }

// run queues job on key's lane, starting the lane if it is idle.
func (l *lanes) run(key string, job func()) { l.runOr(key, job, nil) }

// runOr is run for work that leaves something to undo when it never runs:
// dropped is called then, in its place.
func (l *lanes) runOr(key string, run, dropped func()) {
	job := laneJob{run: run, dropped: dropped}
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		job.drop()
		return
	}
	if queue, busy := l.queues[key]; busy {
		l.queues[key] = append(queue, job)
		l.mu.Unlock()
		return
	}
	l.queues[key] = nil
	l.running.Add(1)
	l.mu.Unlock()
	crash.Go("running a session's commands", func() { l.drain(key, job) })
}

// busy counts the lanes at work, leaving out the one named.
func (l *lanes) busy(except string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := len(l.queues)
	if _, there := l.queues[except]; there {
		n--
	}
	return n
}

func (j laneJob) drop() {
	if j.dropped != nil {
		j.dropped()
	}
}

// close drops everything queued and anything that arrives later, then waits
// up to timeout for the jobs already running to return. It reports whether
// they all did.
func (l *lanes) close(timeout time.Duration) bool {
	l.mu.Lock()
	l.closed = true
	var left []laneJob
	for key, queue := range l.queues {
		left = append(left, queue...)
		l.queues[key] = nil
	}
	l.mu.Unlock()
	for _, job := range left {
		job.drop()
	}
	done := make(chan struct{})
	crash.Go("waiting for commands to end", func() {
		l.running.Wait()
		close(done)
	})
	select {
	case <-done:
		return true
	case <-time.After(timeout):
		return false
	}
}

// drain runs job and then everything queued behind it. The key goes only
// under the lock and only once the queue is empty, so work arriving while the
// lane winds down queues behind the rest rather than overtaking it. A job
// that fails is still just a job that returned: the lane goes on.
func (l *lanes) drain(key string, job laneJob) {
	defer l.running.Done()
	for {
		// Most jobs answer for their own panic (tracked). One that does not
		// must not leave its session's lane busy for good.
		_ = crash.Contain("a command", job.run)
		l.mu.Lock()
		queue := l.queues[key]
		if len(queue) == 0 {
			delete(l.queues, key)
			l.mu.Unlock()
			return
		}
		job, l.queues[key] = queue[0], queue[1:]
		l.mu.Unlock()
	}
}
