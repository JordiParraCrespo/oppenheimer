//go:build unix

package execx_test

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/execx"
)

func sh(script string) execx.Spec {
	return execx.Spec{Name: "sh", Args: []string{"-c", script}}
}

func asError(t *testing.T, err error) *execx.Error {
	t.Helper()
	var e *execx.Error
	if !errors.As(err, &e) {
		t.Fatalf("want *execx.Error, got %T: %v", err, err)
	}
	return e
}

func TestTimeoutIsReportedAsTimedOut(t *testing.T) {
	spec := sh("exec sleep 5")
	spec.Timeout = 100 * time.Millisecond
	spec.WaitDelay = 500 * time.Millisecond
	start := time.Now()
	_, err := execx.Run(context.Background(), spec)
	if took := time.Since(start); took > 2*time.Second {
		t.Fatalf("returned after %s, want within the timeout plus the wait delay", took)
	}
	e := asError(t, err)
	if !e.TimedOut || e.Canceled {
		t.Fatalf("TimedOut=%v Canceled=%v, want a timeout", e.TimedOut, e.Canceled)
	}
}

func TestAParentDeadlineCountsAsTimedOut(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	_, err := execx.Run(ctx, sh("exec sleep 5"))
	if e := asError(t, err); !e.TimedOut {
		t.Fatalf("TimedOut=%v, want the caller's deadline reported as a timeout", e.TimedOut)
	}
}

func TestCallerCancelIsReportedAsCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	spec := sh("exec sleep 5")
	spec.Timeout = time.Minute
	_, err := execx.Run(ctx, spec)
	e := asError(t, err)
	if !e.Canceled || e.TimedOut {
		t.Fatalf("TimedOut=%v Canceled=%v, want a cancel", e.TimedOut, e.Canceled)
	}
}

// The shell starts a grandchild that inherits its stdout and prints the
// grandchild's pid, so the test can look for it afterwards.
const grandchild = "sleep 30 & echo $!; wait"

func TestKillGroupEndsAGrandchildHoldingTheOutput(t *testing.T) {
	spec := sh(grandchild)
	spec.KillGroup = true
	spec.Timeout = 100 * time.Millisecond
	spec.WaitDelay = 500 * time.Millisecond
	start := time.Now()
	res, err := execx.Run(context.Background(), spec)
	took := time.Since(start)
	if e := asError(t, err); !e.TimedOut {
		t.Fatalf("TimedOut=%v, want a timeout", e.TimedOut)
	}
	if took >= spec.Timeout+spec.WaitDelay {
		t.Fatalf("returned after %s: the group kill should close the output before the wait delay", took)
	}
	pid := pidOf(t, res.Out)
	deadline := time.Now().Add(2 * time.Second)
	for running(pid) {
		if time.Now().After(deadline) {
			t.Fatalf("grandchild %d still running after the group was killed", pid)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// With a grace the command ends itself, its cleanup done; one that ignores the
// request, and a helper that does, are killed once the grace is over.
func TestGraceLetsTheCommandCleanUpBeforeTheKill(t *testing.T) {
	for name, tc := range map[string]struct {
		script string
		want   string
	}{
		"one that listens":              {"trap 'echo cleaned; exit 1' TERM; sleep 30 & wait", "cleaned"},
		"one that does not":             {"trap '' TERM; echo stuck; sleep 30; sleep 30", "stuck"},
		"a helper that does not listen": {"(trap '' TERM; echo helper; exec sleep 30) & sleep 30", "helper"},
	} {
		t.Run(name, func(t *testing.T) {
			spec := sh(tc.script)
			spec.KillGroup, spec.Grace, spec.WaitDelay = true, 300*time.Millisecond, 5*time.Second
			spec.Timeout = 300 * time.Millisecond
			start := time.Now()
			res, err := execx.Run(context.Background(), spec)
			if e := asError(t, err); !e.TimedOut {
				t.Fatalf("TimedOut=%v, want a timeout", e.TimedOut)
			}
			if !strings.Contains(res.Out, tc.want) {
				t.Fatalf("printed %q, want %q", res.Out, tc.want)
			}
			if took := time.Since(start); took > 3*time.Second {
				t.Fatalf("returned after %s: the kill after the grace did not land", took)
			}
		})
	}
}

// Without the group kill only the shell dies; the grandchild keeps the output
// open and the call returns because WaitDelay stops waiting for it. That is
// why both exist: the delay bounds the call, the group kill ends the helpers.
func TestWithoutKillGroupOnlyTheWaitDelayEndsTheCall(t *testing.T) {
	spec := sh(grandchild)
	spec.Timeout = 100 * time.Millisecond
	spec.WaitDelay = 500 * time.Millisecond
	start := time.Now()
	res, err := execx.Run(context.Background(), spec)
	took := time.Since(start)
	if pid, perr := strconv.Atoi(strings.TrimSpace(res.Out)); perr == nil {
		t.Cleanup(func() { _ = syscall.Kill(pid, syscall.SIGKILL) })
	}
	if err == nil {
		t.Fatal("want an error")
	}
	if took < spec.Timeout+spec.WaitDelay {
		t.Fatalf("returned after %s, before the wait delay could have ended it", took)
	}
	if took > spec.Timeout+spec.WaitDelay+2*time.Second {
		t.Fatalf("returned after %s: the wait delay did not bound the call", took)
	}
}

func TestOutputIsReturnedOnFailure(t *testing.T) {
	script := "echo out; echo err >&2; echo err2 >&2; exit 3"
	for _, tc := range []struct {
		name        string
		output      execx.Output
		out         string
		first, last string
	}{
		{"combined", execx.Combined, "out\nerr\nerr2", "out", "err2"},
		{"stdout", execx.Stdout, "out", "err", "err2"},
		{"separate", execx.Separate, "out", "err", "err2"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			spec := sh(script)
			spec.Output = tc.output
			res, err := execx.Run(context.Background(), spec)
			if res.Out != tc.out {
				t.Fatalf("Out = %q, want %q", res.Out, tc.out)
			}
			e := asError(t, err)
			if e.FirstLine != tc.first || e.LastLine != tc.last {
				t.Fatalf("FirstLine=%q LastLine=%q, want %q and %q", e.FirstLine, e.LastLine, tc.first, tc.last)
			}
			if e.TimedOut || e.Canceled {
				t.Fatalf("TimedOut=%v Canceled=%v on a plain failure", e.TimedOut, e.Canceled)
			}
			var exitErr *exec.ExitError
			if !errors.As(err, &exitErr) || exitErr.ExitCode() != 3 {
				t.Fatalf("want an *exec.ExitError with code 3, got %v", err)
			}
			if !errors.As(execx.Cause(err), &exitErr) {
				t.Fatalf("Cause = %T, want the *exec.ExitError", execx.Cause(err))
			}
			if got := e.Error(); got != "sh: "+tc.first {
				t.Fatalf("Error() = %q", got)
			}
		})
	}
}

// Separate hands each stream on whole and apart; a regression that shared
// one pipe again would mix stderr into Out.
func TestSeparateKeepsTheStreamsApart(t *testing.T) {
	spec := sh("echo one; echo two >&2; echo three")
	spec.Output = execx.Separate
	res, err := execx.Run(context.Background(), spec)
	if err != nil {
		t.Fatal(err)
	}
	if res.Out != "one\nthree" || res.Stderr != "two" {
		t.Fatalf("Out=%q Stderr=%q", res.Out, res.Stderr)
	}
	if res.OutTruncated || res.StderrTruncated {
		t.Fatal("nothing was cut")
	}
}

// Limit keeps the end of a stream, where a failure explains itself, and says
// it cut; without it a command printing without end would hold the caller's
// memory.
func TestLimitKeepsTheLastBytesOfEachStream(t *testing.T) {
	spec := sh("seq 1 5000; echo tail; seq 1 3 >&2")
	spec.Output = execx.Separate
	spec.Limit = 16
	res, err := execx.Run(context.Background(), spec)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(res.Out, "4999\n5000\ntail") || len(res.Out) > 16 || !res.OutTruncated {
		t.Fatalf("Out=%q truncated=%v", res.Out, res.OutTruncated)
	}
	if res.Stderr != "1\n2\n3" || res.StderrTruncated {
		t.Fatalf("Stderr=%q truncated=%v", res.Stderr, res.StderrTruncated)
	}
}

func TestTrailingNewlinesAreTrimmedOnly(t *testing.T) {
	res, err := execx.Run(context.Background(), sh(`printf '  lead\n\n  inner  \n\n'`))
	if err != nil {
		t.Fatal(err)
	}
	if want := "  lead\n\n  inner  "; res.Out != want {
		t.Fatalf("Out = %q, want %q", res.Out, want)
	}
}

func TestNilEnvInheritsAndAGivenEnvIsExact(t *testing.T) {
	t.Setenv("EXECX_TEST", "inherited")
	script := `echo "${EXECX_TEST:-unset}"`

	res, err := execx.Run(context.Background(), sh(script))
	if err != nil || res.Out != "inherited" {
		t.Fatalf("nil Env: Out=%q err=%v, want the parent's value", res.Out, err)
	}

	spec := sh(script)
	spec.Env = []string{"EXECX_TEST=given"}
	if res, err = execx.Run(context.Background(), spec); err != nil || res.Out != "given" {
		t.Fatalf("given Env: Out=%q err=%v", res.Out, err)
	}

	spec.Env = []string{}
	if res, err = execx.Run(context.Background(), spec); err != nil || res.Out != "unset" {
		t.Fatalf("empty Env: Out=%q err=%v, want nothing inherited", res.Out, err)
	}
}

func TestDirIsWhereTheCommandRuns(t *testing.T) {
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	spec := sh("pwd -P")
	spec.Dir = dir
	res, err := execx.Run(context.Background(), spec)
	if err != nil || res.Out != dir {
		t.Fatalf("Out=%q err=%v, want %q", res.Out, err, dir)
	}
}

func TestAMissingCommandIsAnError(t *testing.T) {
	_, err := execx.Run(context.Background(), execx.Spec{Name: "execx-no-such-command"})
	if e := asError(t, err); e.FirstLine != "" || !strings.HasPrefix(e.Error(), "execx-no-such-command: ") {
		t.Fatalf("Error() = %q", e.Error())
	}
}

func pidOf(t *testing.T, out string) int {
	t.Helper()
	pid, err := strconv.Atoi(strings.TrimSpace(out))
	if err != nil {
		t.Fatalf("no pid in output %q", out)
	}
	return pid
}

// running reports whether pid is a live process. A zombie is not: in a
// container whose init does not reap, a killed orphan stays one.
func running(pid int) bool {
	if err := syscall.Kill(pid, 0); err != nil {
		return false
	}
	stat, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	if err != nil {
		return true
	}
	// The state follows the command name, which is in parentheses.
	s := string(stat)
	if i := strings.LastIndexByte(s, ')'); i >= 0 && i+2 < len(s) {
		return s[i+2] != 'Z'
	}
	return true
}

// ReapGroup ends what a command left running in its group once it exits on
// its own; without it a background child outlives the call and any limit
// the caller set on it.
func TestReapGroupEndsWhatTheCommandLeftBehind(t *testing.T) {
	pidFile := filepath.Join(t.TempDir(), "pid")
	spec := sh("sleep 30 >/dev/null 2>&1 & echo $! > " + pidFile)
	spec.KillGroup, spec.ReapGroup = true, true
	if _, err := execx.Run(context.Background(), spec); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(pidFile)
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for syscall.Kill(pid, 0) == nil {
		if time.Now().After(deadline) {
			_ = syscall.Kill(pid, syscall.SIGKILL)
			t.Fatal("the background child outlived the call")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// A caller reading a command's output while it runs (a bot's turn streaming
// to the chat) sees stdout as it is printed, gets stderr apart, and can give
// the command its input; Result still holds the bounded tail.
func TestStreamSeesStdoutWhileItRunsAndStdinIsRead(t *testing.T) {
	spec := sh(`while IFS= read -r line; do echo "got $line"; done; echo oops >&2`)
	spec.Output = execx.Separate
	spec.Stdin = strings.NewReader("one\ntwo\n")
	var seen strings.Builder
	spec.Stream = &seen

	res, err := execx.Run(context.Background(), spec)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if seen.String() != "got one\ngot two\n" {
		t.Fatalf("stream saw %q", seen.String())
	}
	if res.Out != "got one\ngot two" || res.Stderr != "oops" {
		t.Fatalf("result out %q stderr %q", res.Out, res.Stderr)
	}
}
