package main_test

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	pairfile "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/file"
	pairmemory "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/memory"
	pairtoken "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/adapters/token"
	pairapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
)

// These tests type commands at the built binary, as a person at a host does,
// with the real git and tmux and a stand-in for the agent
// (testdata/agent.sh). Everything is in a home and on a tmux server of the
// test's own. They need git 2.28 (`init -b`), tmux 3.2 (the oldest the runner
// supports) and any POSIX sh, and have run on git 2.43 and tmux 3.4.

// machine is a host with the runner and an agent on it.
type machine struct {
	t      *testing.T
	home   string
	runner string
	remote string
	env    []string
}

func newMachine(t *testing.T) *machine {
	t.Helper()
	for tool, oldest := range map[string]string{"git": "2.28", "tmux": "3.2", "go": "1.26"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skipf("%s %s or later is not installed", tool, oldest)
		}
	}
	// Not t.TempDir: a Unix socket's path is cut short at about a hundred
	// bytes, which a test's name and macOS's TMPDIR use up.
	home, err := os.MkdirTemp("/tmp", "opp")
	if err != nil {
		t.Fatal(err)
	}
	if home, err = filepath.EvalSymlinks(home); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := os.RemoveAll(home); err != nil {
			t.Error(err)
		}
	})
	bin := filepath.Join(home, "bin")
	if err := os.Mkdir(bin, 0o700); err != nil {
		t.Fatal(err)
	}
	agent, err := os.ReadFile("testdata/agent.sh")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin, "claude"), agent, 0o700); err != nil { //nolint:gosec // a program has to be executable
		t.Fatal(err)
	}
	m := &machine{t: t, home: home, runner: filepath.Join(bin, "runner"), remote: filepath.Join(home, "origin.git")}
	if out, err := exec.Command("go", "build", "-o", m.runner, ".").CombinedOutput(); err != nil {
		t.Fatalf("build the runner: %v\n%s", err, out)
	}
	m.env = []string{
		"HOME=" + home, "PATH=" + bin + ":" + os.Getenv("PATH"), "SHELL=/bin/sh", "TERM=xterm-256color", "LANG=C.UTF-8",
		"TMUX_TMPDIR=" + home, "RUNNER_AGENT_UPDATES=off", "RUNNER_WHATSAPP=off", "RUNNER_TELEGRAM=off", "RUNNER_DEVICES=off",
		"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com", "GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
	}
	t.Cleanup(m.reboot)
	seed := filepath.Join(home, "seed")
	m.git("init", "-q", "--bare", "-b", "main", m.remote)
	m.git("init", "-q", "-b", "main", seed)
	m.git("-C", seed, "commit", "-q", "--allow-empty", "-m", "seed")
	m.git("-C", seed, "push", "-q", m.remote, "main")
	return m
}

func (m *machine) command(name string, args ...string) *exec.Cmd {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	m.t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env, cmd.Dir = m.env, m.home
	return cmd
}

// git runs a git command that has to work and returns what it printed.
func (m *machine) git(args ...string) string {
	m.t.Helper()
	out, err := m.command("git", args...).CombinedOutput()
	if err != nil {
		m.t.Fatalf("git %s: %v\n%s", strings.Join(args, " "), err, out)
	}
	return string(out)
}

// sessions is `runner sessions …`, typed inside a session when self is one.
func (m *machine) sessions(self string, args ...string) string {
	m.t.Helper()
	cmd := m.command(m.runner, append([]string{"sessions"}, args...)...)
	if self != "" {
		cmd.Env = append(cmd.Env[:len(cmd.Env):len(cmd.Env)], "OPPENHEIMER_SESSION="+self)
	}
	out, err := cmd.CombinedOutput()
	if err != nil {
		m.t.Fatalf("sessions %s: %v\n%s", strings.Join(args, " "), err, out)
	}
	return string(out)
}

// create starts a session and returns its id.
func (m *machine) create() string {
	m.t.Helper()
	out := m.sessions("", "create", "--repo", "acme/web", "--remote", m.remote)
	fields := strings.Fields(out)
	if len(fields) < 2 || fields[0] != "session" {
		m.t.Fatalf("create printed %q", out)
	}
	return fields[1]
}

// row is a session's line in what a command listed, without the header.
func row(out, id string) string {
	for line := range strings.Lines(out) {
		if strings.HasPrefix(line, id) {
			return line
		}
	}
	return ""
}

// reads waits until `sessions ls` lists the session in a state.
func (m *machine) reads(id, state string) {
	m.t.Helper()
	var listed string
	for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
		listed = m.sessions("", "ls")
		if fields := strings.Fields(row(listed, id)); len(fields) > 1 && fields[1] == state {
			return
		}
	}
	m.t.Fatalf("%s never read %s:\n%s", id, state, listed)
}

// agentStarts is how many times an agent has been started so far.
func (m *machine) agentStarts() int {
	m.t.Helper()
	raw, err := os.ReadFile(filepath.Join(m.home, "agent.log"))
	if err != nil {
		m.t.Fatal(err)
	}
	return strings.Count(string(raw), "\n")
}

// hears waits until a line that says all of what was typed into a session's
// agent.
func (m *machine) hears(id string, what ...string) {
	m.t.Helper()
	var heard []byte
	for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
		heard, _ = os.ReadFile(filepath.Join(m.home, "heard.log")) //nolint:errcheck // absent until an agent is typed into
		for line := range strings.Lines(string(heard)) {
			if strings.HasPrefix(line, id+" ") && !slices.ContainsFunc(what, func(w string) bool { return !strings.Contains(line, w) }) {
				return
			}
		}
	}
	m.t.Fatalf("%s was never told %q; the agents heard:\n%s", id, what, heard)
}

// reboot takes away the tmux server and every agent on it.
func (m *machine) reboot() {
	_ = m.command("tmux", "-L", "oppenheimer", "kill-server").Run() //nolint:errcheck // there may be none
}

// pair writes the pairing `runner run` needs, with a control plane that
// answers nothing. `runner register` cannot: it refuses root, which a
// container's tests run as.
func (m *machine) pair() {
	m.t.Helper()
	plane := httptest.NewServer(http.NotFoundHandler())
	m.t.Cleanup(plane.Close)
	identities := pairapp.NewIdentities(pairapp.IdentitiesOptions{
		Registry: pairfile.NewRegistry(filepath.Join(m.home, ".oppenheimer")), ControlPlane: pairmemory.New(), Signer: pairtoken.New(),
	})
	if _, err := identities.Register(m.t.Context(), pairapp.IdentitiesRegisterInput{
		RegisterInput: pairapp.RegisterInput{Token: "opr_reg_0123456789abcdef0123", ControlPlaneURL: plane.URL, Name: "test"},
	}); err != nil {
		m.t.Fatal(err)
	}
}

// daemon starts `runner run` and returns what stops it, as the service
// manager does.
func (m *machine) daemon() (stop func()) {
	m.t.Helper()
	cmd := exec.Command(m.runner, "run")
	var log bytes.Buffer
	cmd.Env, cmd.Dir, cmd.Stdout, cmd.Stderr = m.env, m.home, &log, &log
	if err := cmd.Start(); err != nil {
		m.t.Fatal(err)
	}
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	stopped := false
	stop = func() {
		if stopped {
			return
		}
		stopped = true
		if err := cmd.Process.Signal(syscall.SIGTERM); err != nil && !errors.Is(err, os.ErrProcessDone) {
			m.t.Error(err)
		}
		select {
		case err := <-exited:
			if err != nil {
				m.t.Errorf("the daemon ended with %v:\n%s", err, &log)
			}
		case <-time.After(30 * time.Second):
			_ = cmd.Process.Kill()
			<-exited
			m.t.Errorf("the daemon did not stop:\n%s", &log)
		}
	}
	m.t.Cleanup(stop)
	socket := filepath.Join(m.home, ".oppenheimer", "run", "runner.sock")
	for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		if _, err := os.Stat(socket); err == nil {
			return stop
		}
	}
	stop()
	m.t.Fatalf("the daemon never opened its socket:\n%s", &log)
	return nil
}

// A session with no daemon: made, listed, brought back after a reboot, and
// closed with its branch on the remote.
// Breaks if a command stops wiring one of the pieces it needs, which no test
// of a package on its own sees.
func TestASessionFromCreateToClose(t *testing.T) {
	m := newMachine(t)
	id := m.create()
	m.reads(id, "idle")

	m.reboot()
	m.reads(id, "stopped")
	m.sessions("", "restart", id)
	m.reads(id, "idle")
	if starts := m.agentStarts(); starts != 2 {
		t.Errorf("the agent started %d times, want once by create and once by restart", starts)
	}

	closed := m.sessions("", "close", id)
	if !strings.Contains(closed, "pushed") {
		t.Errorf("close printed %q", closed)
	}
	if branches := m.git("-C", m.remote, "branch"); !strings.Contains(branches, "oppenheimer/"+id) {
		t.Errorf("the session's branch is not on the remote:\n%s", branches)
	}
	m.reads(id, "closed")
}

// An agent's child: it blocks on a question, its parent's agent is told so,
// answers it, and is told that it is done; and none of it is lost when the daemon is
// replaced under them, as an update does.
func TestAChildIsAnsweredAcrossADaemonRestart(t *testing.T) {
	m := newMachine(t)
	m.pair()
	parent := m.create()
	m.reads(parent, "idle")
	stop := m.daemon()

	child := strings.TrimSpace(m.sessions(parent, "run", "--name", "helper", "ask delete it"))
	settles := func(want string) {
		t.Helper()
		out := m.sessions(parent, "wait", "--timeout", "40s", child)
		if got := strings.Fields(row(out, child)); len(got) < 2 || got[1] != want {
			t.Fatalf("the child settled as %v, want %s", got, want)
		}
	}
	settles("blocked")
	m.hears(parent, child, "blocked")

	stop()
	m.daemon()
	settles("blocked")
	if told := m.sessions(parent, "send", child, "yes"); !strings.Contains(told, "the agent started working") {
		t.Errorf("send printed %q, want it to say the agent started on the answer", told)
	}
	settles("done")
	m.hears(child, "yes")
	m.hears(parent, child, "done")
	if starts := m.agentStarts(); starts != 2 {
		t.Errorf("%d agents were started, want the parent's and the child's: replacing the daemon leaves them running", starts)
	}
}

// Sessions made and ended from a shell while the daemon runs are the daemon's
// own: it keeps one it was not told of over the link, runs a child under it,
// ends that child with it, and still has it right after a restart.
// Breaks if a command changes the sessions in its own process beside a daemon
// that holds them, which then does not know the new one and writes back an old
// copy of a changed one.
func TestTheDaemonHoldsWhatIsTypedOnTheHost(t *testing.T) {
	m := newMachine(t)
	m.pair()
	stop := m.daemon()

	id := m.create()
	m.reads(id, "idle")
	if kept := m.sessions("", "keep", id); !strings.Contains(kept, "comes back on its own") {
		t.Errorf("keep printed %q", kept)
	}
	child := strings.TrimSpace(m.sessions(id, "run", "--name", "helper", "ask delete it"))
	m.reads(child, "blocked")
	if opened := m.sessions("", "window", id); !strings.Contains(opened, "window 1 opened") {
		t.Errorf("window printed %q", opened)
	}

	if closed := m.sessions("", "close", id); !strings.Contains(closed, "pushed") {
		t.Errorf("close printed %q", closed)
	}
	m.reads(id, "closed")
	m.reads(child, "stopped")
	stop()
	m.daemon()
	m.reads(id, "closed")
	m.sessions("", "restart", child)
	// It asks its question again.
	m.reads(child, "blocked")
}

// The daemon's git reaches a remote with the ssh of the shell a command was
// typed in, which the service does not have.
// Breaks if a create or a close asked of the daemon loses the person's
// ssh-agent, and a private repository with it.
func TestTheDaemonsGitUsesTheShellsSSH(t *testing.T) {
	m := newMachine(t)
	m.pair()
	m.daemon()
	ssh := filepath.Join(m.home, "ssh.sh")
	// Runs what git asked of the other end here: the last argument.
	if err := os.WriteFile(ssh, []byte("#!/bin/sh\nfor ask; do :; done\nexec sh -c \"$ask\"\n"), 0o700); err != nil { //nolint:gosec // a program has to be executable
		t.Fatal(err)
	}
	m.env = append(slices.Clone(m.env), "GIT_SSH_COMMAND="+ssh)
	m.remote = "ssh://git@example.test" + m.remote
	id := m.create()
	if closed := m.sessions("", "close", id); !strings.Contains(closed, "pushed") {
		t.Errorf("close printed %q", closed)
	}
}

// Ctrl-C on a close leaves the daemon closing, and the command says that
// rather than name a worktree that is about to go.
func TestCtrlCOnACloseSaysTheRunnerGoesOn(t *testing.T) {
	m := newMachine(t)
	m.pair()
	m.daemon()
	id := m.create()
	closing, out := m.closeWhilePushing(id, "sleep 2")
	if err := closing.Process.Signal(syscall.SIGINT); err != nil {
		t.Fatal(err)
	}
	if err := closing.Wait(); err == nil {
		t.Error("an interrupted close says it worked")
	}
	if !strings.Contains(out.String(), "goes on closing") || strings.Contains(out.String(), "worktree kept") {
		t.Errorf("the interrupted close printed:\n%s", out)
	}
	m.reads(id, "closed")
}

// A daemon that stops while it pushes a closing session's branch ends the push
// and says so to whoever asked, naming the worktree it kept; the close asked
// again finishes.
// Breaks if the daemon leaves the command halfway: its git goes on with nobody
// holding the session, and the person reads that no runner is running.
func TestADaemonThatStopsEndsACloseUnderWay(t *testing.T) {
	m := newMachine(t)
	m.pair()
	stop := m.daemon()
	id := m.create()
	closing, out := m.closeWhilePushing(id, "sleep 30")
	stop()
	if err := closing.Wait(); err == nil {
		t.Error("a close cut short says it worked")
	}
	for _, want := range []string{"worktree kept at", "The runner was stopping"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("the close does not say %q:\n%s", want, out)
		}
	}

	if err := os.Remove(filepath.Join(m.remote, "hooks", "pre-receive")); err != nil {
		t.Fatal(err)
	}
	m.daemon()
	if closed := m.sessions("", "close", id); !strings.Contains(closed, "pushed") {
		t.Errorf("the second close printed %q", closed)
	}
}

// closeWhilePushing starts `sessions close` and returns once its push is at the
// remote, which does what the shell command says before it takes it.
func (m *machine) closeWhilePushing(id, remoteDoes string) (closing *exec.Cmd, out *bytes.Buffer) {
	m.t.Helper()
	hook, pushing := filepath.Join(m.remote, "hooks", "pre-receive"), filepath.Join(m.home, "pushing")
	if err := os.WriteFile(hook, []byte("#!/bin/sh\ntouch "+pushing+"\n"+remoteDoes+"\n"), 0o700); err != nil { //nolint:gosec // a hook has to be executable
		m.t.Fatal(err)
	}
	closing, out = m.command(m.runner, "sessions", "close", id), &bytes.Buffer{}
	closing.Stdout, closing.Stderr = out, out
	if err := closing.Start(); err != nil {
		m.t.Fatal(err)
	}
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if _, err := os.Stat(pushing); err == nil {
			return closing, out
		}
		if time.Now().After(deadline) {
			m.t.Fatal("the close never pushed")
		}
	}
}
