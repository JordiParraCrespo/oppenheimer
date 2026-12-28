package cli

import (
	"context"
	"io"
	"net/http"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

// One process changes this host's sessions: the daemon, which a command asks
// over the local socket, or, with none running, the command itself while it
// holds layout.SessionsLock. Two at once would each write what the other
// cannot see.

const (
	// holderWait is how long a command waits for whoever holds the sessions
	// to answer or finish: a daemon that is starting or stopping, or another
	// command.
	holderWait = time.Minute
	// holderPoll is how often it looks again.
	holderPoll = 200 * time.Millisecond
	// daemonProbe is how long a daemon has to say it is there.
	daemonProbe = 2 * time.Second
)

// changeSessions runs a change to this host's sessions where it belongs:
// ask, over the daemon's socket, or here, in this process.
func (a *App) changeSessions(ctx context.Context, ask func(Delegation) error, here func() error) error {
	daemon := a.daemonSocket()
	waiting, cancel := context.WithTimeout(ctx, holderWait)
	defer cancel()
	for {
		if daemon.answers(waiting) {
			return ask(daemon)
		}
		release, free, err := filelock.TryAcquire(a.Paths.SessionsLock())
		if err != nil {
			return err
		}
		if free {
			defer release()
			return a.changeHere(here)
		}
		select {
		case <-waiting.Done():
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return hostdomain.ErrRunnerDown.WithDetail(
				"another runner process is changing this host's sessions and did not finish within %s; try again, or restart the runner's service",
				holderWait)
		case <-time.After(holderPoll):
		}
	}
}

// changeHere is a change made by this process, which holds the sessions'
// lock: on the sessions as they are on disk now, not as they were when the
// command started.
func (a *App) changeHere(here func() error) error {
	if err := a.Sessions.Reload(); err != nil {
		return err
	}
	if a.Children != nil {
		// A parent that ended here takes its children with it, and this process
		// is what ends them.
		defer a.Children.Settle()
	}
	return here()
}

// daemonSocket is the client of this host's own daemon, whatever session the
// command is typed in.
func (a *App) daemonSocket() Delegation {
	return Delegation{Socket: a.Paths.Socket(), Self: "", Out: io.Discard}
}

// answers reports whether a daemon is serving the socket.
func (d Delegation) answers(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, daemonProbe)
	defer cancel()
	return d.call(ctx, http.MethodGet, "/healthz", nil, nil) == nil
}
