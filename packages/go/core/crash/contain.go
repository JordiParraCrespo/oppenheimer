package crash

import (
	"context"
	"fmt"
	"log/slog"
	"runtime/debug"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/retry"
)

// again is how long Keep waits before it runs a job that panicked again. A bug
// that is met every time costs a line each minute, not a busy loop.
var again = []time.Duration{time.Second, 5 * time.Second, 20 * time.Second, time.Minute}

// settled is how long a job must have run for its next panic to be a new one.
const settled = 5 * time.Minute

// Go runs a job beside the caller. A bug in it ends the job, not the process:
// the panic is logged with its stack, on the process's logger. doing says in a
// few words what the job is.
//
// The job's own defers have run by then. What else has to be told that the job
// is gone, a reader waiting for its answer, needs GoOr.
func Go(doing string, job func()) { GoOr(doing, job, nil) }

// GoOr is Go for a job somebody waits on: failed is called with the panic, as
// an error, in place of what the job would have said at its end.
func GoOr(doing string, job func(), failed func(error)) {
	go func() {
		if err := Contain(doing, job); err != nil && failed != nil {
			failed(err)
		}
	}()
}

// Keep runs a loop until it returns or ctx ends, starting it again after a
// panic, later each time. The loop must be one that can be started afresh.
func Keep(ctx context.Context, doing string, loop func(ctx context.Context)) {
	backoff := retry.Backoff{Steps: again}
	for {
		began := time.Now()
		if Contain(doing, func() { loop(ctx) }) == nil {
			return
		}
		if time.Since(began) >= settled {
			backoff.Reset()
		}
		if retry.Wait(ctx, backoff.Next()) != nil {
			return
		}
	}
}

// GoIn is Go for a job of a group that is waited for.
func GoIn(group *sync.WaitGroup, doing string, job func()) {
	group.Go(func() { _ = Contain(doing, job) })
}

// Try runs a job that can fail here. A panic is its error.
func Try(doing string, job func() error) (err error) {
	if bug := Contain(doing, func() { err = job() }); bug != nil {
		return bug
	}
	return err
}

// Contain runs job here and returns the panic that ended it, logged with its
// stack, or nil when it returned.
func Contain(doing string, job func()) (err error) {
	defer func() {
		if reason := recover(); reason != nil {
			err = fmt.Errorf("%s: panic: %v", doing, reason)
			slog.Default().Error("a bug ended a job of this process; the rest goes on",
				slog.String("doing", doing), slog.Any("panic", reason), slog.String("stack", string(debug.Stack())))
		}
	}()
	job()
	return nil
}
