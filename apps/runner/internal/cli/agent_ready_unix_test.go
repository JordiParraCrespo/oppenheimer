//go:build darwin || linux

package cli

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
)

// The window waiting for a missing agent starts it when `runner agents
// ready` says so. Said while an install holds the agent's lock, the window
// would start a file still being copied, fail, and close.
func TestAgentReadyWaitsForAnInstallToLetGo(t *testing.T) {
	home := t.TempDir()
	t.Setenv(layout.EnvHome, home)
	paths := layout.Paths{Home: home}
	if err := os.MkdirAll(paths.Run(), 0o700); err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir()
	agent := filepath.Join(bin, "fake-agent")
	if err := os.WriteFile(agent, []byte("#!/bin/sh\n"), 0o755); err != nil { //nolint:gosec // an executable stand-in
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	ctx := context.Background()

	release, err := lockAgent(ctx, paths.AgentLock("fake-agent"), syscall.LOCK_EX)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if code, err := AgentReady(ctx, "fake-agent", &out); code == ExitOK || err != nil {
		t.Fatalf("ready during an install = %d, %v (%q), want 1 and nothing said", code, err, out.String())
	}
	release()
	if code, err := AgentReady(ctx, "fake-agent", &out); code != ExitOK || err != nil || strings.TrimSpace(out.String()) != agent {
		t.Fatalf("ready once installed = %d, %v (%q), want 0 and %s", code, err, out.String(), agent)
	}
	if code, _ := AgentReady(ctx, "not-an-agent-here", &out); code == ExitOK {
		t.Fatal("ready said yes for an agent that is nowhere")
	}
}

// An agent only the person's shell finds (a .zshenv, fish's config) is
// there: launched as before, not shown as missing while it runs. One the
// shell names but cannot run (bash as sh names a file without its x bit) is
// not.
func TestAnAgentOnlyThePersonsShellFindsIsThereIfItCanRun(t *testing.T) {
	dir := t.TempDir()
	agent := filepath.Join(dir, "fake-agent")
	shell := filepath.Join(t.TempDir(), "shell")
	stand := "#!/bin/sh\necho 'a greeting from a profile'\necho " + agent + "\n"
	if err := os.WriteFile(shell, []byte(stand), 0o755); err != nil { //nolint:gosec // a stand-in for the person's shell
		t.Fatal(err)
	}
	t.Setenv("SHELL", shell)
	ctx := context.Background()

	if err := os.WriteFile(agent, []byte("#!/bin/sh\n"), 0o644); err != nil { //nolint:gosec // not executable, on purpose
		t.Fatal(err)
	}
	if got := agentPath(ctx, "fake-agent"); got != "" {
		t.Fatalf("a file without its x bit was found at %q", got)
	}
	if err := os.Chmod(agent, 0o755); err != nil { //nolint:gosec // the agent installed
		t.Fatal(err)
	}
	if got := agentPath(ctx, "fake-agent"); got != agent {
		t.Fatalf("agentPath = %q, want %s from the person's shell", got, agent)
	}
}
