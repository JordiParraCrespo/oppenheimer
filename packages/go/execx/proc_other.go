//go:build !unix

package execx

import (
	"os/exec"
	"time"
)

// killGroupOnCancel is a no-op without process groups: the command alone is
// killed, and WaitDelay still bounds the wait for its output.
func killGroupOnCancel(*exec.Cmd, time.Duration) (done func()) { return func() {} }

// killGroup is a no-op without process groups.
func killGroup(int) {}
