package tmux_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session whose agent is missing keeps its pane and says how to install
// the agent; once the runner says it is ready, the agent starts with the
// launch's own task, quotes and all. Launched as it was, the pane exited at
// once and the session died with it.
//
// The window starts the agent on the runner's word, not on finding the file:
// an install copies the executable in place, and a file still being written
// cannot be run, so the window would die. Here the stand-in `ready` says "not
// yet" while an install is marked as running, and points at a folder that is
// not on PATH, as the person's shell may.
//
// What is typed into the window meanwhile (a prompt, a bot's message) is
// neither run nor kept: the window holds no shell, and it drops the text
// rather than leave it for the agent to read as a stale task. The stand-in
// agent is itself a shell reading its input, so a kept prompt would run.
//
// Run through real tmux, which hands the line to $SHELL -c; the stand-in
// $SHELL runs it with sh. Needs tmux 3.2 (the oldest the runner's attach
// supports), any POSIX sh, stty, and base64 --decode (GNU coreutils, or
// macOS's).
func TestAMissingAgentsWindowStartsItOnTheRunnersWordAndRunsNothingTyped(t *testing.T) {
	dir := t.TempDir()
	elsewhere := filepath.Join(dir, "elsewhere")
	if err := os.Mkdir(elsewhere, 0o755); err != nil {
		t.Fatal(err)
	}
	shell := filepath.Join(dir, "shell")
	if err := os.WriteFile(shell, []byte("#!/bin/sh\nexec /bin/sh \"$@\"\n"), 0o755); err != nil { //nolint:gosec // an executable stand-in for the person's shell
		t.Fatal(err)
	}
	installing := filepath.Join(dir, "installing")
	agentFile := filepath.Join(elsewhere, "fake-agent")
	ready := filepath.Join(dir, "ready")
	readyScript := "#!/bin/sh\n[ -e " + installing + " ] && exit 1\n[ -x " + agentFile + " ] || exit 1\necho " + agentFile + "\n"
	if err := os.WriteFile(ready, []byte(readyScript), 0o755); err != nil { //nolint:gosec // a stand-in for `runner agents ready`
		t.Fatal(err)
	}
	t.Setenv("SHELL", shell)
	s := server(t)
	ctx := context.Background()

	handoff := filepath.Join(dir, "handoff")
	task := `don't break "$HOME" \' \\`
	line := "fake-agent --permission-mode auto 'don'\\''t break \"$HOME\" \\'\\'' \\\\'"
	command := domain.MissingAgentCommandLine("fake-agent", "oppenheimer-runner agents install fake-agent", []string{ready}, line, handoff)
	if err := s.Create(ctx, "opp-missing", dir, command, nil); err != nil {
		t.Fatal(err)
	}
	screen := pollUntil(func() string {
		body, _ := s.CaptureBody(ctx, "opp-missing:0")
		return body
	}, "This window starts it as soon as it is installed.")
	if !strings.Contains(screen, "`fake-agent` is not installed on this host.") ||
		!strings.Contains(screen, "oppenheimer-runner agents install fake-agent") {
		t.Fatalf("the pane shows %q, want the missing agent and its install command", screen)
	}

	pwned := filepath.Join(dir, "pwned")
	if err := s.Paste(ctx, "opp-missing:0", "prompt", "touch "+pwned); err != nil {
		t.Fatal(err)
	}
	if err := s.PressKeys(ctx, "opp-missing:0", []string{"Enter"}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond)
	if _, err := os.Stat(pwned); err == nil {
		t.Fatal("a prompt typed into the waiting window ran as a shell command")
	}

	// The install has put the executable in place but is not done.
	if err := os.WriteFile(installing, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	argsFile := filepath.Join(dir, "args")
	agent := "#!/bin/sh\nprintf '%s\\n' \"$@\" > " + argsFile + "\nexec sh\n"
	if err := os.WriteFile(agentFile, []byte(agent), 0o755); err != nil { //nolint:gosec // the agent the person installs
		t.Fatal(err)
	}
	time.Sleep(3 * time.Second)
	if _, err := os.Stat(argsFile); err == nil {
		t.Fatal("the agent started while its install was still running")
	}
	if _, err := os.Stat(handoff); err == nil {
		t.Fatal("the window said it had started the agent while its install was still running")
	}
	if err := os.Remove(installing); err != nil {
		t.Fatal(err)
	}
	got := pollUntil(func() string {
		b, _ := os.ReadFile(argsFile)
		return string(b)
	}, "\n")
	if want := "--permission-mode\nauto\n" + task + "\n"; got != want {
		t.Fatalf("the agent started with %q, want %q", got, want)
	}
	if _, err := os.Stat(handoff); err != nil {
		t.Fatalf("the window started the agent and wrote no handoff: %v", err)
	}
	time.Sleep(time.Second)
	if _, err := os.Stat(pwned); err == nil {
		t.Fatal("a prompt typed while the agent was missing reached it once it started")
	}
}

// pollUntil reads until what read returns contains want, for up to ten
// seconds, and returns the last thing it read.
func pollUntil(read func() string, want string) string {
	var last string
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		if last = read(); strings.Contains(last, want) {
			return last
		}
	}
	return last
}
