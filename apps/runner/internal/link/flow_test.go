package link

import (
	"context"
	"testing"
	"testing/synctest"
	"time"
)

func TestFlowWindowPausesAtTheWindowAndResumesOnCredit(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := NewFlowWindow()
		ctx := context.Background()
		if !w.Acquire(ctx) {
			t.Fatal("a fresh window must admit a read")
		}
		w.Sent(CreditWindow)
		acquired := make(chan bool, 1)
		go func() { acquired <- w.Acquire(ctx) }()
		select {
		case <-acquired:
			t.Fatal("a spent window must block the next read")
		case <-time.After(50 * time.Millisecond):
		}
		w.Credit(1)
		select {
		case ok := <-acquired:
			if !ok {
				t.Fatal("credit must let the read proceed")
			}
		case <-time.After(time.Second):
			t.Fatal("credit did not wake the reader")
		}
	})
}

func TestFlowWindowReleasesOnCloseAndOnContext(t *testing.T) {
	w := NewFlowWindow()
	w.Sent(CreditWindow)
	done := make(chan bool, 1)
	go func() { done <- w.Acquire(context.Background()) }()
	w.Close()
	if ok := <-done; ok {
		t.Fatal("a closed window must answer false")
	}

	w2 := NewFlowWindow()
	w2.Sent(CreditWindow)
	ctx, cancel := context.WithCancel(context.Background())
	go func() { done <- w2.Acquire(ctx) }()
	cancel()
	if ok := <-done; ok {
		t.Fatal("a cancelled context must answer false")
	}
}
