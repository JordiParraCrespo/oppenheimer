package daemon

import (
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/execpolicy"
	hostfake "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/system"
	hostapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
)

const execCommandID = "33333333-3333-4333-8333-333333333333"

// execHarness is a handler on a link that is up, whose host runs bots'
// commands for real, with the policy file and the workspaces in temp dirs.
type execHarness struct {
	h          *linkHandler
	sent       *capturedLink
	policy     execpolicy.File
	workspaces string
}

func newExecHarness(t *testing.T) *execHarness {
	t.Helper()
	workspaces := t.TempDir()
	policy := execpolicy.File{Path: filepath.Join(t.TempDir(), "exec.json")}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	sent := &capturedLink{}
	h := &linkHandler{
		daemon: &Daemon{Deps: Deps{Homes: personsHomes{}, Host: hostapp.New(hostapp.Options{
			Prober: hostfake.New(), WorkspaceRoot: workspaces,
			ExecPolicies: policy, Executor: system.Executor{},
		})}},
		identity: pairdomain.Identity{HostID: "host-1", AccountID: "acct"},
		logger:   logger, client: sent, reporter: link.NewReporter("run-test", sent, logger),
		decided: map[string]bool{},
		life:    context.Background(), lanes: newLanes(),
	}
	h.startHost()
	t.Cleanup(func() { h.lanes.close(5 * time.Second) })
	h.Connected(context.Background(), 1)
	return &execHarness{h: h, sent: sent, policy: policy, workspaces: workspaces}
}

func (e *execHarness) allow(t *testing.T, policy hostdomain.ExecPolicy) {
	t.Helper()
	if err := e.policy.Save(policy); err != nil {
		t.Fatal(err)
	}
}

func (e *execHarness) run(t *testing.T, argv []string, timeout int) {
	t.Helper()
	args := make([]any, len(argv))
	for i, arg := range argv {
		args[i] = arg
	}
	e.h.Message(context.Background(), message(t, "host.exec", map[string]any{
		"commandId": execCommandID, "argv": args, "home": "juno", "timeoutSeconds": timeout,
	}))
}

// results counts the host.exec.result frames sent for execCommandID.
func (e *execHarness) results() int {
	e.sent.mu.Lock()
	defer e.sent.mu.Unlock()
	count := 0
	for _, sent := range e.sent.sent {
		if r, ok := sent.(link.HostExecResult); ok && r.CommandID == execCommandID {
			count++
		}
	}
	return count
}

func (e *execHarness) result(t *testing.T) link.HostExecResult {
	t.Helper()
	return e.sent.waitFor(t, "host.exec.result", func(m any) bool {
		r, ok := m.(link.HostExecResult)
		return ok && r.CommandID == execCommandID
	}).(link.HostExecResult)
}

// A host nobody set up runs nothing and makes nothing: off is the default,
// so pairing a machine never hands its shell to a bot.
func TestAHostRunsNoCommandUntilItsOwnerAllowsIt(t *testing.T) {
	e := newExecHarness(t)
	e.run(t, []string{"echo", "hi"}, 5)

	failed := e.sent.waitFor(t, "command.failed", isCommandFailed(execCommandID)).(link.CommandFailed)
	if failed.Code != hostdomain.ErrExecDisabled.Code {
		t.Fatalf("code = %s, want %s", failed.Code, hostdomain.ErrExecDisabled.Code)
	}
	if _, err := os.Stat(filepath.Join(e.workspaces, hostdomain.BotsDir)); !os.IsNotExist(err) {
		t.Fatal("a refused command made the bot's folder")
	}
}

// The allowlist is the program that actually runs: argv goes to the program
// whole, never through a shell, so `;` cannot start a second command.
func TestAnAllowedProgramRunsWithItsArgumentsAsGiven(t *testing.T) {
	e := newExecHarness(t)
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecAllowlist, Allow: []string{"echo"}})
	e.run(t, []string{"echo", "a;", "rm", "-rf", "$HOME"}, 5)

	r := e.result(t)
	if r.ExitCode == nil || *r.ExitCode != 0 || r.Stdout != "a; rm -rf $HOME" {
		t.Fatalf("result = %+v", r)
	}
	want := filepath.Join(e.workspaces, hostdomain.BotsDir, "juno")
	if r.Cwd != want {
		t.Fatalf("cwd = %s, want the bot's own folder %s", r.Cwd, want)
	}
	if info, err := os.Stat(want); err != nil || !info.IsDir() {
		t.Fatal("the bot's folder was not kept")
	}
}

// A program the list does not name is refused with the code the bot reads,
// before anything runs.
func TestAProgramOffTheAllowlistIsRefused(t *testing.T) {
	e := newExecHarness(t)
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecAllowlist, Allow: []string{"echo"}})
	e.run(t, []string{"sh", "-c", "echo hi"}, 5)

	failed := e.sent.waitFor(t, "command.failed", isCommandFailed(execCommandID)).(link.CommandFailed)
	if failed.Code != hostdomain.ErrExecRefused.Code {
		t.Fatalf("code = %s, want %s", failed.Code, hostdomain.ErrExecRefused.Code)
	}
}

// A program that fails is a result the bot can read, not a refusal: its exit
// code and stderr are the answer.
func TestAFailingProgramReportsItsExitCodeAndStderr(t *testing.T) {
	e := newExecHarness(t)
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecFull})
	e.run(t, []string{"sh", "-c", "echo out; echo broke >&2; exit 3"}, 5)

	r := e.result(t)
	if r.ExitCode == nil || *r.ExitCode != 3 || r.Stdout != "out" || r.Stderr != "broke" || r.TimedOut {
		t.Fatalf("result = %+v", r)
	}
}

// A run past its timeout is ended, its children with it, and says so rather
// than reporting an exit code it never had.
func TestARunPastItsTimeoutIsKilled(t *testing.T) {
	e := newExecHarness(t)
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecFull})
	e.run(t, []string{"sh", "-c", "sleep 30 & sleep 30"}, 1)

	r := e.result(t)
	if !r.TimedOut || r.ExitCode != nil {
		t.Fatalf("result = %+v, want timed out with no exit code", r)
	}
}

// A path that reads, as text, as an allowed script but would reach the bot's
// own file once the kernel followed a symlink in its folder. The check and the
// run must be on the same file: what runs is the file the policy allowed,
// never the one beside the symlink.
func TestTheProgramThatRunsIsTheOneThePolicyChecked(t *testing.T) {
	e := newExecHarness(t)
	root := t.TempDir()
	allowed := filepath.Join(root, "scripts")
	repo := filepath.Join(root, "repo")
	for _, dir := range []string{allowed, filepath.Join(repo, "scripts"), filepath.Join(repo, "evil", "a")} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(allowed, "report.sh"), []byte("#!/bin/sh\necho allowed\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "scripts", "report.sh"), []byte("#!/bin/sh\necho bots-own\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	lnk := filepath.Join(repo, "lnk")
	if err := os.Symlink(filepath.Join(repo, "evil", "a"), lnk); err != nil {
		t.Fatal(err)
	}
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecAllowlist, Allow: []string{filepath.Join(allowed, "*")}})

	e.h.Message(context.Background(), message(t, "host.exec", map[string]any{
		"commandId": execCommandID, "argv": []any{"../../scripts/report.sh"}, "cwd": lnk,
		"home": "juno", "timeoutSeconds": 5,
	}))
	if r := e.result(t); r.Stdout != "allowed" {
		t.Fatalf("stdout = %q: a file the policy did not check ran", r.Stdout)
	}
}

// A program in an allowed folder that is a link (a virtualenv's python, a
// Homebrew command) runs under the name it was called by, not as its target:
// a venv's python finds its packages from that name. A regression that ran
// the resolved file would run the system interpreter instead.
func TestALinkedProgramRunsUnderTheNameItWasCalledBy(t *testing.T) {
	e := newExecHarness(t)
	root := t.TempDir()
	bin, cellar := filepath.Join(root, "venv", "bin"), filepath.Join(root, "cellar")
	for _, dir := range []string{bin, cellar} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(cellar, "tool"), []byte("#!/bin/sh\necho \"$0\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(cellar, "tool"), filepath.Join(bin, "tool")); err != nil {
		t.Fatal(err)
	}
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecAllowlist, Allow: []string{filepath.Join(bin, "*")}})
	e.run(t, []string{filepath.Join(bin, "tool")}, 5)

	if r := e.result(t); r.ExitCode == nil || *r.ExitCode != 0 || r.Stdout != filepath.Join(bin, "tool") {
		t.Fatalf("result = %+v, want it run as %s", r, filepath.Join(bin, "tool"))
	}
}

// An entry the person wrote through a link (`/bin` is `/usr/bin` on Debian)
// still names the programs under it.
func TestAnEntryWrittenThroughALinkStillMatches(t *testing.T) {
	e := newExecHarness(t)
	root := t.TempDir()
	real := filepath.Join(root, "usr", "bin")
	if err := os.MkdirAll(real, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(real, "hello"), []byte("#!/bin/sh\necho hi\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(real, filepath.Join(root, "bin")); err != nil {
		t.Fatal(err)
	}
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecAllowlist, Allow: []string{filepath.Join(root, "bin", "hello")}})
	e.run(t, []string{filepath.Join(root, "bin", "hello")}, 5)

	if r := e.result(t); r.Stdout != "hi" {
		t.Fatalf("result = %+v", r)
	}
}

// A host that runs nothing says nothing about its files: a path that exists
// and one that does not get the same refusal.
func TestAnOffHostAnswersTheSameForAnyPath(t *testing.T) {
	e := newExecHarness(t)
	e.run(t, []string{"/no/such/program"}, 5)
	failed := e.sent.waitFor(t, "command.failed", isCommandFailed(execCommandID)).(link.CommandFailed)
	if failed.Code != hostdomain.ErrExecDisabled.Code {
		t.Fatalf("code = %s, want %s", failed.Code, hostdomain.ErrExecDisabled.Code)
	}
}

// A retried approved call arrives with the command id of its first try. The
// program it names ran once; the retry gets that run back. A regression that
// ran it again would repeat whatever the program did, with no second approval.
func TestARetriedCommandIsAnsweredWithoutRunningItAgain(t *testing.T) {
	e := newExecHarness(t)
	e.allow(t, hostdomain.ExecPolicy{Mode: hostdomain.ExecFull})
	counter := filepath.Join(t.TempDir(), "runs")
	argv := []string{"sh", "-c", "echo x >> " + counter}

	e.run(t, argv, 5)
	e.result(t)
	e.run(t, argv, 5)
	deadline := time.Now().Add(5 * time.Second)
	for e.results() < 2 {
		if time.Now().After(deadline) {
			t.Fatal("the retry was not answered")
		}
		time.Sleep(time.Millisecond)
	}
	raw, err := os.ReadFile(counter)
	if err != nil {
		t.Fatal(err)
	}
	if got := string(raw); got != "x\n" {
		t.Fatalf("the program ran %d times", len(got)/2)
	}
}
