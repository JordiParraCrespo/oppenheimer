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

// A session whose agent is missing keeps its pane, says how to install the
// agent and hands over a shell; once the shell exits with the agent
// installed, the agent starts with the launch's own task, quotes and all.
// Launched as it was, the pane exited at once and the session died with it.
//
// Run through real tmux, which hands the line to $SHELL -c: the stand-in
// $SHELL here runs those lines with sh, and as the person's shell it installs
// the agent and exits. Needs tmux 3.2 (the oldest the runner's attach
// supports), any POSIX sh and base64 --decode (GNU coreutils, or macOS's).
func TestAMissingAgentsPaneOpensAShellThenStartsTheAgentOnceInstalled(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "bin")
	if err := os.Mkdir(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	argsFile := filepath.Join(dir, "args")
	agent := filepath.Join(bin, "fake-agent")
	shell := filepath.Join(dir, "shell")
	stand := "#!/bin/sh\n" +
		`if [ "$1" = -c ]; then exec /bin/sh -c "$2"; fi` + "\n" +
		"printf '#!/bin/sh\\nprintf \"%%s\\\\n\" \"$@\" > " + argsFile + "\\nexec sleep 60\\n' > " + agent + "\n" +
		"chmod +x " + agent + "\n"
	if err := os.WriteFile(shell, []byte(stand), 0o755); err != nil { //nolint:gosec // an executable stand-in for the person's shell
		t.Fatal(err)
	}
	t.Setenv("SHELL", shell)
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	s := server(t)
	ctx := context.Background()

	task := `don't break "$HOME" \' \\`
	line := strings.Join([]string{"fake-agent", "--permission-mode", "auto", "'don'\\''t break \"$HOME\" \\'\\'' \\\\'"}, " ")
	command := domain.MissingAgentCommandLine("fake-agent", "oppenheimer-runner agents install fake-agent", line)
	if err := s.Create(ctx, "opp-missing", dir, command, nil); err != nil {
		t.Fatal(err)
	}

	deadline := time.Now().Add(10 * time.Second)
	var got []byte
	for time.Now().Before(deadline) {
		if got, _ = os.ReadFile(argsFile); len(got) > 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if want := "--permission-mode\nauto\n" + task + "\n"; string(got) != want {
		t.Fatalf("the agent started with %q, want %q", got, want)
	}
	screen, err := s.CaptureBody(ctx, "opp-missing:0")
	if err != nil {
		t.Fatalf("the pane is gone: %v", err)
	}
	if !strings.Contains(screen, "`fake-agent` is not installed on this host") ||
		!strings.Contains(screen, "Install it with `oppenheimer-runner agents install fake-agent`") {
		t.Fatalf("the pane shows %q, want the missing agent and its install command", screen)
	}
}
