//go:build unix

package system_test

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// collected gathers lines from the run's goroutine.
type collected struct {
	mu    sync.Mutex
	lines []string
	seen  chan struct{}
}

func (c *collected) add(line string) {
	c.mu.Lock()
	c.lines = append(c.lines, line)
	c.mu.Unlock()
	if c.seen != nil {
		select {
		case c.seen <- struct{}{}:
		default:
		}
	}
}

func (c *collected) all() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.lines...)
}

func shProc(t *testing.T, script, stdin string) domain.BotTurnProcess {
	t.Helper()
	return domain.BotTurnProcess{Program: "/bin/sh", Args: []string{"-c", script}, Dir: t.TempDir(), Stdin: stdin, Timeout: time.Minute}
}

// Each line Claude Code prints is handed over whole, as it comes: a last
// line without a newline included, one too long for the link dropped rather
// than cut into JSON that will not parse; the message arrives on stdin.
func TestATurnsLinesAreHandedOverWhole(t *testing.T) {
	script := `read -r msg; echo "{\"got\":\"$msg\"}"; head -c ` + strconv.Itoa(link.BotTurnOutputLineMaxChars+1) +
		` /dev/zero | tr '\0' x; echo; printf 'last'`
	var out collected
	end, err := system.BotTurns{}.Run(context.Background(), shProc(t, script, "hello\n"), out.add)
	if err != nil {
		t.Fatal(err)
	}
	if got := out.all(); len(got) != 2 || got[0] != `{"got":"hello"}` || got[1] != "last" {
		t.Fatalf("lines = %q", got)
	}
	if end.ExitCode == nil || *end.ExitCode != 0 || end.Stopped || end.TimedOut {
		t.Fatalf("end = %+v", end)
	}
}

// A run that fails ends with its exit code and what it said on stderr.
func TestAFailedTurnKeepsItsExitCodeAndStderr(t *testing.T) {
	end, err := system.BotTurns{}.Run(context.Background(), shProc(t, `echo "Invalid API key" >&2; exit 3`, ""), func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	if end.ExitCode == nil || *end.ExitCode != 3 || !strings.Contains(end.Stderr, "Invalid API key") {
		t.Fatalf("end = %+v", end)
	}
}

// Stop ends the run and whatever it started: a helper left running would
// keep working, and holding the output, after the person stopped the turn.
func TestAStoppedTurnEndsItsWholeProcessGroup(t *testing.T) {
	marker := filepath.Join(t.TempDir(), "helper-ran-on")
	script := `(sleep 2; touch ` + marker + `) & echo started; wait`
	out := collected{seen: make(chan struct{}, 1)}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan domain.BotTurnEnd, 1)
	go func() {
		end, _ := system.BotTurns{}.Run(ctx, shProc(t, script, ""), out.add)
		done <- end
	}()
	<-out.seen
	cancel()
	end := <-done
	if !end.Stopped || end.ExitCode != nil {
		t.Fatalf("end = %+v, want stopped with no exit code", end)
	}
	time.Sleep(2500 * time.Millisecond)
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatal("the helper the turn started outlived the stop")
	}
}

// A run past its time is ended and says so.
func TestATurnPastItsTimeIsEnded(t *testing.T) {
	proc := shProc(t, `sleep 30`, "")
	proc.Timeout = 200 * time.Millisecond
	end, err := system.BotTurns{}.Run(context.Background(), proc, func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	if !end.TimedOut || end.ExitCode != nil {
		t.Fatalf("end = %+v, want timed out", end)
	}
}
