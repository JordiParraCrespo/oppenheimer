package daemon

import (
	"context"
	"sync"
)

// turn is a lock whose wait ends with a context, for work that holds it for
// minutes: a mutex would keep the one waiting past the daemon's stop. Its
// zero value is free.
type turn struct {
	once sync.Once
	held chan struct{}
}

func (t *turn) slot() chan struct{} {
	t.once.Do(func() { t.held = make(chan struct{}, 1) })
	return t.held
}

// take waits for the turn, and reports false when ctx ended first.
func (t *turn) take(ctx context.Context) bool {
	if ctx.Err() != nil {
		return false
	}
	select {
	case t.slot() <- struct{}{}:
		return true
	case <-ctx.Done():
		return false
	}
}

func (t *turn) release() { <-t.slot() }
