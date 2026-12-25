//go:build darwin || linux

package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/packages/go/execx"
)

// agentProbeTimeout bounds asking the person's shell where an agent is: a
// shell whose config hangs is no answer, and the agent counts as missing.
const agentProbeTimeout = 3 * time.Second

// agentReadyWait is how long `runner agents ready` waits for an install or
// an update of the agent to let go before it says "not yet".
const agentReadyWait = time.Second

// agentCommand is the shape of a catalog command: one word the shell reads
// as itself.
var agentCommand = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

// agentPath is where command is found the way a session's window starts it:
// on the runner's PATH, which every pane inherits, or else through the
// person's own shell, which tmux hands a window's line to and which may add
// directories of its own (a .zshenv, fish's config). "" when neither finds
// an executable file. The shell's answer is checked here, not trusted: bash
// as sh names a file it could not run.
func agentPath(ctx context.Context, command string) string {
	if path, err := exec.LookPath(command); err == nil {
		return path
	}
	shell := os.Getenv("SHELL")
	if shell == "" || !agentCommand.MatchString(command) {
		return ""
	}
	res, err := execx.Run(ctx, execx.Spec{
		Name: shell, Args: []string{"-c", "command -v " + command},
		Timeout: agentProbeTimeout, KillGroup: true, ReapGroup: true, Output: execx.Stdout, Limit: 4096,
	})
	if err != nil {
		return ""
	}
	lines := strings.Split(strings.TrimSpace(res.Out), "\n")
	path := strings.TrimSpace(lines[len(lines)-1])
	if !filepath.IsAbs(path) {
		return ""
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0o111 == 0 {
		return ""
	}
	return path
}

// AgentReady is `runner agents ready <command>`, what a session's window
// asks while it waits for a missing agent: it prints where the agent is and
// exits 0 once the agent is there and nothing is installing or updating it,
// so the window never starts a file still being written. It exits 1, saying
// nothing, while either is not so.
func AgentReady(ctx context.Context, command string, out io.Writer) (int, error) {
	path := agentPath(ctx, command)
	if path == "" {
		return ExitFailure, nil
	}
	paths, err := layout.ResolvePaths()
	if err != nil {
		return ExitFailure, err
	}
	wait, cancel := context.WithTimeout(ctx, agentReadyWait)
	defer cancel()
	release, err := lockAgent(wait, paths.AgentLock(command), syscall.LOCK_SH)
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return ExitFailure, nil
	case err == nil:
		release()
	}
	// A lock file that cannot be opened guards nothing: a session's launch
	// goes ahead without it too (agentGate).
	_, err = fmt.Fprintln(out, path)
	return ExitOK, err
}
