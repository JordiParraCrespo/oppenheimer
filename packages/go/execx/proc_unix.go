//go:build unix

package execx

import (
	"os/exec"
	"syscall"
	"time"
)

// killGroupOnCancel runs the command in a process group of its own and, when
// its context ends, kills the group rather than the command alone. A command
// that hands work to helpers (git's `git-remote-https` and `ssh`) passes them
// its output; killing only the command would leave them running, holding that
// output open, and the call would not return until they gave up by themselves.
//
// With a grace the group is asked to end first, and killed once that is over.
// The caller runs done when the command has returned: a helper that did not
// listen goes then, and the kill still to come is called off, since the
// group's id may be another's by the time it would land.
func killGroupOnCancel(cmd *exec.Cmd, grace time.Duration) (done func()) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if grace <= 0 {
		cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
		return func() {}
	}
	// Set by Cancel, which has returned by the time Wait does.
	var last *time.Timer
	cmd.Cancel = func() error {
		pid := cmd.Process.Pid
		last = time.AfterFunc(grace, func() { killGroup(pid) })
		return syscall.Kill(-pid, syscall.SIGTERM)
	}
	return func() {
		if last != nil && last.Stop() {
			killGroup(cmd.Process.Pid)
		}
	}
}

// killGroup kills every process left in the group led by pid. A group with
// nobody left in it is not an error.
func killGroup(pid int) {
	_ = syscall.Kill(-pid, syscall.SIGKILL)
}
