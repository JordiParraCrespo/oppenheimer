// Package retry spaces the tries of something that keeps failing. What is
// tried, for how long and when to give up stay with the caller.
package retry

import (
	"context"
	"math/rand/v2"
	"time"
)

// Backoff is the wait before each next try: Steps in order, then the last one
// for as long as it keeps failing. It is not safe for concurrent use.
type Backoff struct {
	Steps []time.Duration
	// Jitter spreads each wait by up to this share of it either way (0.1 is
	// ±10 %), so clients that failed together do not all try again together.
	Jitter float64

	failed int
}

// Doubling is the steps from first to last, each twice the one before.
func Doubling(first, last time.Duration) []time.Duration {
	var steps []time.Duration
	for d := first; d > 0 && d < last; d *= 2 {
		steps = append(steps, d)
	}
	return append(steps, last)
}

// Next is how long to wait after one more failure.
func (b *Backoff) Next() time.Duration {
	if len(b.Steps) == 0 {
		return 0
	}
	step := b.Steps[min(b.failed, len(b.Steps)-1)]
	b.failed++
	return step + time.Duration((rand.Float64()*2-1)*b.Jitter*float64(step)) //nolint:gosec // a spread, not a secret
}

// Reset starts over from the first step, after a try that worked.
func (b *Backoff) Reset() { b.failed = 0 }

// Wait returns nil after d, or ctx's error as soon as ctx ends. A d of zero
// or less does not wait.
func Wait(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
