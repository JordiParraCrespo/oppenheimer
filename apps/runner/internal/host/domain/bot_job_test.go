package domain

import (
	"testing"
	"time"
)

// What breaks this: a job told on another account's link, or one that names no
// account (an older runner's) told on none.
func TestAJobIsItsOwnAccountsAndOneThatNamesNoneIsAnyones(t *testing.T) {
	for _, c := range []struct {
		job, link string
		want      bool
	}{
		{"ada", "ada", true},
		{"bob", "ada", false},
		{"", "ada", true},
	} {
		if got := (BotJob{Account: c.job}).For(c.link); got != c.want {
			t.Errorf("a job of %q on the link of %q: %v, want %v", c.job, c.link, got, c.want)
		}
	}
}

func TestAJobIsPastItsTimeOnlyAfterTheLongestOneMayRun(t *testing.T) {
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	job := BotJob{StartedAt: start}
	if job.PastItsTime(start.Add(BotJobMaxDuration)) || !job.PastItsTime(start.Add(BotJobMaxDuration+time.Second)) {
		t.Fatal("the limit is the last moment a job may run")
	}
}
