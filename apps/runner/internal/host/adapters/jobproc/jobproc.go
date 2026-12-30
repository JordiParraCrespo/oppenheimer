//go:build unix

// Package jobproc runs bots' jobs as processes of their own: each in a new
// process group, its output appended to a log, its exit code written beside
// it by the shell that wraps it, so a runner that restarts reads how a job
// ended without having been its parent.
package jobproc

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
	"syscall"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// wrapper runs the job, then writes its exit code atomically. It takes the
// exit file first and the job's argv after it, so nothing of the job is
// ever parsed by the shell.
const wrapper = `exit_file=$1; shift; "$@"; code=$?; printf '%s\n' "$code" > "$exit_file.tmp" && mv "$exit_file.tmp" "$exit_file"`

// Processes is app.BotJobProcesses on a Unix host.
type Processes struct {
	// Shell is the POSIX shell that wraps each job; empty is /bin/sh.
	Shell string
}

var _ app.BotJobProcesses = Processes{}

func (p Processes) Start(argv []string, dir string, env []string, logPath, exitPath string) (int, error) {
	shell := p.Shell
	if shell == "" {
		shell = "/bin/sh"
	}
	log, err := os.OpenFile(logPath, os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600) //nolint:gosec // the job's log, under the runner's own state
	if err != nil {
		return 0, err
	}
	defer func() { _ = log.Close() }()
	args := append([]string{"-c", wrapper, "opp-job", exitPath}, argv...)
	// A job outlives the call that starts it, and the runner itself: no context ends it.
	cmd := exec.CommandContext(context.Background(), shell, args...) //nolint:gosec // the bot's own command, run in its own home as a turn would
	cmd.Dir, cmd.Env, cmd.Stdout, cmd.Stderr = dir, env, log, log
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		return 0, err
	}
	pid := cmd.Process.Pid
	// Reaped here while this runner lives; after a restart it is init's.
	crash.Go("waiting for a job", func() { _ = cmd.Wait() })
	return pid, nil
}

func (Processes) Alive(pid int) bool {
	if pid <= 0 {
		return false
	}
	// The group, not its leader: a child that outlived the shell (one that
	// ignored a cancel's SIGTERM) still counts, and is ended with it.
	err := syscall.Kill(-pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

func (Processes) End(pid int, force bool) error {
	if pid <= 0 {
		return nil
	}
	signal := syscall.SIGTERM
	if force {
		signal = syscall.SIGKILL
	}
	err := syscall.Kill(-pid, signal)
	if errors.Is(err, syscall.ESRCH) {
		return nil
	}
	return err
}

// Boot names this boot: the kernel's boot id on Linux, the boot time on
// macOS; "" when neither can be read.
func (Processes) Boot() string {
	if id, err := os.ReadFile("/proc/sys/kernel/random/boot_id"); err == nil {
		return strings.TrimSpace(string(id))
	}
	return bootTime()
}
