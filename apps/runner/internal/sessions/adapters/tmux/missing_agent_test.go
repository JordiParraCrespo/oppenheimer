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
// the agent; once it is installed, the agent starts with the launch's own
// task, quotes and all. Launched as it was, the pane exited at once and the
// session died with it.
//
// What is typed into the window meanwhile (a prompt, a bot's message) is
// neither run nor kept: the window holds no shell, and it drops the text
// rather than leave it for the agent to read as a stale task. A shell there
// ran `touch pwned` from a prompt as a command; here the stand-in agent is
// itself a shell reading its input, so a prompt kept for it would run too.
//
// Run through real tmux, which hands the line to $SHELL -c; the stand-in
// $SHELL runs it with sh. Needs tmux 3.2 (the oldest the runner's attach
// supports), any POSIX sh and base64 --decode (GNU coreutils, or macOS's).
func TestAMissingAgentsWindowRunsNothingTypedAndStartsTheAgentOnceInstalled(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "bin")
	if err := os.Mkdir(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	shell := filepath.Join(dir, "shell")
	if err := os.WriteFile(shell, []byte("#!/bin/sh\nexec /bin/sh \"$@\"\n"), 0o755); err != nil { //nolint:gosec // an executable stand-in for the person's shell
		t.Fatal(err)
	}
	t.Setenv("SHELL", shell)
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	s := server(t)
	ctx := context.Background()

	task := `don't break "$HOME" \' \\`
	line := "fake-agent --permission-mode auto 'don'\\''t break \"$HOME\" \\'\\'' \\\\'"
	command := domain.MissingAgentCommandLine("fake-agent", "oppenheimer-runner agents install fake-agent", line)
	if err := s.Create(ctx, "opp-missing", dir, command, nil); err != nil {
		t.Fatal(err)
	}
	screen := pollUntil(t, func() string {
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

	argsFile := filepath.Join(dir, "args")
	agent := "#!/bin/sh\nprintf '%s\\n' \"$@\" > " + argsFile + "\nexec sh\n"
	if err := os.WriteFile(filepath.Join(bin, "fake-agent"), []byte(agent), 0o755); err != nil { //nolint:gosec // the agent the person installs
		t.Fatal(err)
	}
	got := pollUntil(t, func() string {
		b, _ := os.ReadFile(argsFile)
		return string(b)
	}, "\n")
	if want := "--permission-mode\nauto\n" + task + "\n"; got != want {
		t.Fatalf("the agent started with %q, want %q", got, want)
	}
	time.Sleep(time.Second)
	if _, err := os.Stat(pwned); err == nil {
		t.Fatal("a prompt typed while the agent was missing reached it once it started")
	}
}

// pollUntil polls read until what it returns contains want, for up to ten
// seconds, and returns the last thing it read.
func pollUntil(t *testing.T, read func() string, want string) string {
	t.Helper()
	var last string
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		if last = read(); strings.Contains(last, want) {
			return last
		}
	}
	return last
}
