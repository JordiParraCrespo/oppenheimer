package retry_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/retry"
)

// The waits grow to the last step and stay there, and a try that worked
// starts them over. Regresses if a long outage runs past the steps, or if
// the next failure after a recovery waits as long as the last one did.
func TestBackoffClimbsStaysAndStartsOver(t *testing.T) {
	b := retry.Backoff{Steps: retry.Doubling(2*time.Second, 30*time.Second)}
	var got []time.Duration
	for range 6 {
		got = append(got, b.Next()/time.Second)
	}
	if want := []time.Duration{2, 4, 8, 16, 30, 30}; !slices.Equal(got, want) {
		t.Fatalf("waits = %v, want %v seconds", got, want)
	}
	b.Reset()
	if got := b.Next(); got != 2*time.Second {
		t.Fatalf("after a reset the wait is %s, want 2s", got)
	}
}

// Jitter stays within its share either way, and does spread.
func TestJitterSpreadsWithinItsShare(t *testing.T) {
	seen := map[time.Duration]bool{}
	for range 200 {
		b := retry.Backoff{Steps: []time.Duration{time.Second}, Jitter: 0.1}
		d := b.Next()
		if d < 900*time.Millisecond || d > 1100*time.Millisecond {
			t.Fatalf("wait = %s, want within 10%% of 1s", d)
		}
		seen[d] = true
	}
	if len(seen) < 2 {
		t.Fatal("every wait was the same")
	}
}

// A wait ends with its context: a shutdown does not sit out a long backoff.
func TestWaitEndsWithItsContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(10*time.Millisecond, cancel)
	if err := retry.Wait(ctx, time.Hour); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want canceled", err)
	}
	if err := retry.Wait(ctx, 0); !errors.Is(err, context.Canceled) {
		t.Fatalf("no wait on an ended context: err = %v, want canceled", err)
	}
	if err := retry.Wait(context.Background(), time.Millisecond); err != nil {
		t.Fatal(err)
	}
}
