package daemon

import (
	"strings"
	"testing"
)

// A runner that hung before it connected left its host offline until somebody
// restarted it. One that is only waiting, or offline, must be left alone: a
// restart would cut every terminal on the host for nothing.
func TestOnlyARunnerThatIsStuckEndsItself(t *testing.T) {
	// moving is a step count that grows at each look.
	moving := func(look int) uint64 { return uint64(look) }
	still := func(int) uint64 { return 7 }
	for name, tc := range map[string]struct {
		now     sight
		steps   func(int) uint64
		answers func(int) uint64
		stuck   string
	}{
		"a start that hangs":                       {sight{}, still, moving, "starting"},
		"a start that waits for a command":         {sight{waiting: true}, still, moving, ""},
		"a last check that hangs, with a link":     {sight{serving: true}, still, moving, ""},
		"a link that is up":                        {sight{started: true, serving: true}, still, moving, ""},
		"a control plane that is away":             {sight{started: true}, moving, moving, ""},
		"a try that never ends":                    {sight{started: true}, still, moving, "link"},
		"no account paired":                        {sight{started: true, alone: true}, still, moving, ""},
		"sessions that do not answer, with a link": {sight{started: true, serving: true}, still, still, "sessions"},
	} {
		t.Run(name, func(t *testing.T) {
			watch, got, looks := hangWatch{}, "", 0
			for ; looks < 10*hungAfter && got == ""; looks++ {
				now := tc.now
				now.steps, now.answers = tc.steps(looks), tc.answers(looks)
				got = watch.look(now)
			}
			if (got == "") != (tc.stuck == "") || !strings.Contains(got, tc.stuck) {
				t.Fatalf("said %q after %d looks, want %q", got, looks, tc.stuck)
			}
			if got != "" && looks < hungAfter {
				t.Fatalf("gave up after %d looks", looks)
			}
		})
	}
}

// Stuck is measured from the last thing that moved, not from the start.
func TestAStandstillStartsOverWhenSomethingMoves(t *testing.T) {
	var s standstill
	for round := range uint64(5) {
		for look := range hungAfter - 1 {
			if s.look(true, round+1) {
				t.Fatalf("stuck in round %d at look %d", round, look)
			}
		}
	}
}
