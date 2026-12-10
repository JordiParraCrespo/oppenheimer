package batch_test

import (
	"reflect"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/batch"
)

func identity(n int) int { return n }

// Order is kept, and a batch closes at the count or before the byte bound.
func TestSplitKeepsOrderUnderBothBounds(t *testing.T) {
	got := batch.Split([]int{3, 3, 3, 3, 3}, 2, 100, identity)
	if want := [][]int{{3, 3}, {3, 3}, {3}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("by count: %v", got)
	}
	got = batch.Split([]int{4, 4, 4}, 10, 9, identity)
	if want := [][]int{{4, 4}, {4}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("by bytes: %v", got)
	}
}

// An item over the byte bound goes alone rather than blocking the ones behind it.
func TestSplitSendsAnOversizedItemAlone(t *testing.T) {
	got := batch.Split([]int{1, 50, 1}, 10, 10, identity)
	if want := [][]int{{1}, {50}, {1}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	if got := batch.Split(nil, 10, 10, identity); got != nil {
		t.Fatalf("empty input: %v", got)
	}
}
