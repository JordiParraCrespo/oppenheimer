package crash

import (
	"context"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// A job somebody waits on must not leave them waiting: the panic is its answer.
func TestAPanicInAJobIsItsAnswerAndNotTheEndOfTheProcess(t *testing.T) {
	answer := make(chan error, 1)
	cleaned := make(chan struct{})
	GoOr("reading the screen", func() {
		defer close(cleaned)
		panic("no screen")
	}, func(err error) { answer <- err })
	<-cleaned
	if err := <-answer; err == nil || !strings.Contains(err.Error(), "reading the screen: panic: no screen") {
		t.Fatalf("answered %v", err)
	}
}

// A loop that is gone for good is worse than a process that is started again:
// nothing says it is missing.
func TestALoopIsStartedAgainAfterAPanicAndSlowsDown(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		runs := 0
		go Keep(ctx, "watching", func(context.Context) { runs++; panic("again") })
		time.Sleep(10 * time.Minute)
		synctest.Wait()
		if runs < 10 || runs > 15 {
			t.Fatalf("ran %d times in ten minutes, want about one a minute", runs)
		}
		stop()
		synctest.Wait()
	})
}

func TestALoopThatReturnsIsOver(t *testing.T) {
	runs := 0
	Keep(t.Context(), "watching", func(context.Context) { runs++ })
	if runs != 1 {
		t.Fatalf("ran %d times", runs)
	}
}
