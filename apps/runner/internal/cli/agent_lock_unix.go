//go:build darwin || linux

package cli

import (
	"context"
	"os"
	"syscall"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// agentLockPoll is how often a wait for an agent's lock tries again.
const agentLockPoll = 100 * time.Millisecond

// launchWaitLimit bounds how long a session waits on its agent's update: past
// one updater's own timeout, the lock is held by something stuck, and a
// launch late is better than none.
const launchWaitLimit = hostdomain.AgentUpdateTimeout + 30*time.Second

// lockAgent takes an agent's lock, waiting for it until ctx ends. how is
// syscall.LOCK_EX or syscall.LOCK_SH.
func lockAgent(ctx context.Context, path string, how int) (release func(), err error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600) //nolint:gosec // the runner's own lock file, under a 0700 directory it owns
	if err != nil {
		return nil, err
	}
	for {
		if err := syscall.Flock(int(f.Fd()), how|syscall.LOCK_NB); err == nil {
			return func() {
				_ = syscall.Flock(int(f.Fd()), syscall.LOCK_UN)
				_ = f.Close()
			}, nil
		}
		select {
		case <-ctx.Done():
			_ = f.Close()
			return nil, ctx.Err()
		case <-time.After(agentLockPoll):
		}
	}
}

// withAgentLock runs fn holding tool's exclusive lock: whatever changes an
// agent CLI's files, an update or an install, runs alone and never under a
// session starting it.
func withAgentLock(ctx context.Context, paths layout.Paths, tool string, fn func() error) error {
	release, err := lockAgent(ctx, paths.AgentLock(tool), syscall.LOCK_EX)
	if err != nil {
		return err
	}
	defer release()
	return fn()
}

// agentGate is the sessions' LaunchGate on the same locks.
type agentGate struct{ paths layout.Paths }

var _ sessionsapp.LaunchGate = agentGate{}

func (g agentGate) Hold(ctx context.Context, command string) func() {
	ctx, cancel := context.WithTimeout(ctx, launchWaitLimit)
	defer cancel()
	release, err := lockAgent(ctx, g.paths.AgentLock(command), syscall.LOCK_SH)
	if err != nil {
		// Waited out, or the lock file could not be opened: launch anyway.
		return func() {}
	}
	return release
}
