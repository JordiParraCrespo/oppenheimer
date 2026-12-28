package daemon

import (
	"context"
	"testing"
	"testing/synctest"
)

// What breaks this: an update check that waits for a round of agent updates
// past the daemon's stop, which then has no time left to end anything else.
func TestAStopEndsTheWaitForADownloadsTurn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var downloads turn
		if !downloads.take(t.Context()) {
			t.Fatal("a free turn was not given")
		}
		ctx, stop := context.WithCancel(t.Context())
		took := make(chan bool, 1)
		go func() { took <- downloads.take(ctx) }()
		synctest.Wait()
		select {
		case <-took:
			t.Fatal("two held the turn at once")
		default:
		}
		stop()
		if <-took {
			t.Fatal("a stopped wait took the turn")
		}
		downloads.release()
		if !downloads.take(t.Context()) {
			t.Fatal("the turn was not given back")
		}
	})
}
