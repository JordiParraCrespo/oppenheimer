package domain

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Run for real in sh: the window says the agent is missing and how to
// install it, hands the person their shell, and once that shell exits with
// the agent installed, starts it with the launch's own arguments, quotes and
// all. A quoting slip here would drop or split the first task.
func TestAMissingAgentsWindowStartsItOnceThePersonInstallsIt(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "bin")
	if err := os.Mkdir(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	argsFile := filepath.Join(dir, "args")
	agent := "fake-agent"
	// The person's "shell" installs the agent and exits, as a person would.
	shell := filepath.Join(dir, "shell")
	install := "#!/bin/sh\nprintf '#!/bin/sh\\nprintf \"%%s\\\\n\" \"$@\" > " + argsFile + "\\n' > " + filepath.Join(bin, agent) +
		"\nchmod +x " + filepath.Join(bin, agent) + "\n"
	if err := os.WriteFile(shell, []byte(install), 0o755); err != nil {
		t.Fatal(err)
	}

	line := shellQuote(agent) + " " + shellQuote("--permission-mode") + " " + shellQuote("auto") + " " + shellQuote("don't break $HOME")
	cmd := exec.Command("sh", "-c", MissingAgentCommandLine(agent, "runner agents install "+agent, line))
	cmd.Env = []string{"PATH=" + bin + ":/usr/bin:/bin", "SHELL=" + shell, "HOME=" + dir}
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("the window exited with %v: %s", err, out)
	}
	if !strings.Contains(string(out), "`fake-agent` is not installed on this host") ||
		!strings.Contains(string(out), "Install it with `runner agents install fake-agent`") {
		t.Fatalf("the window said %q, want the missing agent and its install command", out)
	}
	got, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatalf("the agent never started once installed: %v", err)
	}
	if want := "--permission-mode\nauto\ndon't break $HOME\n"; string(got) != want {
		t.Fatalf("the agent started with %q, want %q", got, want)
	}
}

// An agent the runner does not install is not given a command to run that
// would fail.
func TestAMissingAgentWithNoInstallerSaysSoWithoutACommand(t *testing.T) {
	line := MissingAgentCommandLine("hermes", "", "hermes")
	if strings.Contains(line, "runner agents install") || !strings.Contains(line, "its own documentation") {
		t.Fatalf("got %q, want the documentation pointer and no install command", line)
	}
}
