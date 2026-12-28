package daemon

import (
	"context"
	"log/slog"
	"net"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/lifecycle"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// RunOptions configure the daemon.
type RunOptions struct {
	// ErrorTypeBaseURL is where problem `type` URIs point, shared with the API.
	ErrorTypeBaseURL string
	// ShutdownTimeout bounds the whole stop. launchd kills a job 20 seconds
	// after asking it to stop, systemd after the unit's 30.
	ShutdownTimeout time.Duration
}

// Run is the host agent: the process the service unit starts and keeps alive.
//
// It takes the single-instance lock, closes out any update that was in flight
// when the previous process was replaced, dials the control-plane link and
// keeps it open, serves the local Unix socket, and keeps itself current. It
// deliberately opens no TCP port: everything the browser asks for arrives on
// the link.
func (d *Daemon) Run(ctx context.Context, logger *slog.Logger, opts RunOptions) error {
	release, err := layout.Lock(d.Paths.Lock())
	if err != nil {
		return problem.ErrConflict.WithDetail("%v", err).WithCause(err)
	}
	defer release()

	d.started = time.Now()
	d.noteCrash(logger)
	// Before anything else that can fail: a new version that crashes here is
	// only rolled back if the crash was counted.
	stopped, rolledBack := d.noteBoot(ctx, logger)
	if rolledBack {
		return nil
	}
	defer stopped()
	watching, watched := context.WithCancel(ctx)
	defer watched()
	d.watchHangs(watching)

	if d.devices, err = d.FindDevices(); err != nil {
		return err
	}

	// A layout a newer runner wrote is refused whole; an older runner's one
	// identity moves into the registry before anything reads it.
	if _, err := d.Identities.Version(); err != nil {
		return err
	}
	migrated, err := d.Identities.Migrate()
	if err != nil {
		return err
	}
	if migrated {
		logger.Info("moved this host's identity into the per-account layout")
	}
	identity, err := d.Pairing.Identity()
	if err != nil {
		return err
	}
	logger.Info("runner starting",
		slog.String("version", d.Version),
		slog.String("controlPlane", identity.ControlPlaneURL),
		slog.String("channel", string(identity.Channel)))

	daemon := lifecycle.New(logger, opts.ShutdownTimeout)
	daemon.Add(d.parts(logger, opts)...)
	err = daemon.Run(ctx)
	logger.Info("runner stopped")
	return err
}

// noteCrash says in the log how the last process ended, if it crashed, and has
// this one leave the same trace.
func (d *Daemon) noteCrash(logger *slog.Logger) {
	last, err := crash.Record(d.Paths.Log())
	if err != nil {
		logger.Warn("a crash of this runner would not be kept", slog.Any("error", err))
	}
	if last != nil {
		logger.Error("the runner crashed the last time it ran",
			slog.Time("at", last.At), slog.String("reason", last.Reason), slog.String("report", last.Path))
	}
}

// parts is everything the daemon runs, in the order it starts; it stops in
// reverse, so nothing new comes in while what serves it is going.
func (d *Daemon) parts(logger *slog.Logger, opts RunOptions) []lifecycle.Part {
	loop := func(run func(context.Context, *slog.Logger)) func(context.Context) error {
		return func(ctx context.Context) error {
			run(ctx, logger)
			return nil
		}
	}
	var releaseSessions func()
	parts := []lifecycle.Part{
		{Name: "work folder", Start: func(context.Context) error {
			d.prepareWorkFolder(logger)
			return nil
		}},
		{Name: "sessions", Start: func(ctx context.Context) error {
			var err error
			if releaseSessions, err = d.holdSessions(ctx, logger); err != nil {
				return err
			}
			d.adoptSessions(ctx, logger)
			return nil
		}, Run: loop(d.sessionLoop), Stop: func(context.Context) error {
			// The children being ended because their parent did.
			d.commands.wait()
			d.Children.Settle()
			releaseSessions()
			return nil
		}},
		{Name: "session upkeep", Run: loop(d.sessionUpkeepLoop)},
		{Name: "stray agents", Run: loop(d.strayWrapperLoop)},
	}
	idleAfter, idleProblem := layout.IdleStop(d.setting(layout.EnvIdleStop))
	if idleProblem != "" {
		logger.Warn("idle stop setting ignored", slog.String("problem", idleProblem), slog.Duration("after", idleAfter))
	}
	if idleAfter > 0 {
		parts = append(parts, lifecycle.Part{Name: "idle stop", Run: func(ctx context.Context) error {
			d.idleStopLoop(ctx, logger, idleAfter)
			return nil
		}})
	} else {
		logger.Info("idle sessions are never stopped", slog.String("by", layout.EnvIdleStop))
	}
	if layout.AgentUpdatesEnabled(d.setting(layout.EnvAgentUpdates)) {
		parts = append(parts, lifecycle.Part{Name: "agent updates", Run: loop(d.agentUpdateLoop)})
	} else {
		logger.Info("agent updates are off", slog.String("by", layout.EnvAgentUpdates))
	}
	if d.Updates != nil {
		d.Updates.WaitFor(hostActivity{sessions: d.Sessions, clients: d.Clients, commands: d.commandsUnderWay})
		parts = append(parts, lifecycle.Part{Name: "updates", Run: loop(d.updateLoop)})
	}
	var listener net.Listener
	return append(parts,
		// One outbound socket per paired account, each redialled for as long
		// as this process lives. Sessions do not wait for them: tmux does not
		// care whether the control plane can see it.
		lifecycle.Part{Name: "links", Run: loop(d.identityLoop)},
		lifecycle.Part{Name: "host check", Start: func(ctx context.Context) error {
			d.checkHost(ctx, logger)
			return nil
		}},
		lifecycle.Part{
			Name: "local socket", Critical: true,
			Start: func(ctx context.Context) (err error) {
				if listener, err = d.listen(ctx); err == nil {
					d.starting.done()
					logger.Info("local socket ready", slog.String("socket", d.Paths.Socket()))
				}
				return err
			},
			Run: func(ctx context.Context) error {
				// At once, so each still answers within the drain what became
				// of it.
				defer context.AfterFunc(ctx, d.commands.stop)()
				// And when the socket fails on its own, which ends the daemon.
				defer d.commands.stop()
				return httpx.Serve(ctx, logger, httpx.ServerOptions{
					Listener:          listener,
					ShutdownTimeout:   socketDrain,
					ReadHeaderTimeout: 10 * time.Second,
					IdleTimeout:       120 * time.Second,
				}, d.LocalRouter(opts.ErrorTypeBaseURL, logger))
			},
		},
	)
}

func (d *Daemon) prepareWorkFolder(logger *slog.Logger) {
	// Every boot, not only at pairing: a host paired before the runner knew to
	// ask gets the opt-out the first time it starts, a default root no session
	// has made yet is created to hold it, and a workspace root the user
	// emptied by hand gets it back.
	if err := layout.ExcludeFromIndexing(d.Paths.Workspaces); err != nil {
		logger.Warn("could not keep the workspaces out of the desktop search index",
			slog.String("dir", d.Paths.Workspaces), slog.Any("error", err))
	}
	if d.WorkFolder == nil {
		return
	}
	// The work folder says which layout it is on before anything is made in
	// it.
	if err := d.WorkFolder.Init(); err != nil {
		logger.Warn("could not prepare the work folder",
			slog.String("dir", d.Paths.Workspaces), slog.Any("error", err))
	}
	// Every level's README.md and AGENTS.md, for a folder an older runner
	// made and for anything that changed while none was running.
	d.WorkFolder.WriteGuides()
}

// holdSessions makes this process the one that changes the host's sessions
// (layout.SessionsLock): `runner sessions …` comes to it over the local socket
// from here on. It waits for a command that is changing them now, then reads
// what that command wrote. It fails only when ctx ends while it waits.
func (d *Daemon) holdSessions(ctx context.Context, logger *slog.Logger) (release func(), err error) {
	release, free, err := filelock.TryAcquire(d.Paths.SessionsLock())
	if err == nil && !free {
		logger.Info("waiting for a command that is changing this host's sessions")
		d.starting.wait(func() { release, err = filelock.Acquire(ctx, d.Paths.SessionsLock()) })
	}
	if ctx.Err() != nil {
		if err == nil && release != nil {
			release()
		}
		return nil, ctx.Err()
	}
	if err != nil {
		// Without the lock a command may change them beside this process, which
		// is worth less than a host with no sessions at all.
		logger.Warn("could not take the sessions' lock", slog.Any("error", err))
		release = func() {}
	}
	if err := d.Sessions.Reload(); err != nil {
		logger.Warn("could not read the sessions again", slog.Any("error", err))
	}
	return release, nil
}

// adoptSessions takes back over the sessions that outlived the last process
// in tmux, before anything else looks at them.
func (d *Daemon) adoptSessions(ctx context.Context, logger *slog.Logger) {
	if adopted, err := d.Sessions.Adopt(ctx); err != nil {
		logger.Warn("could not adopt sessions", slog.Any("error", err))
	} else if len(adopted) > 0 {
		logger.Info("sessions adopted", slog.Int("count", len(adopted)))
	}
	d.claimUnowned(logger)
	if orphans, err := d.Sessions.Orphans(ctx); err == nil && len(orphans) > 0 {
		logger.Warn("tmux sessions this runner does not recognise", slog.Any("sessions", orphans))
	}
}

// checkHost logs what keeps this host from running sessions. Not fatal: a
// host missing tmux still reports, and the console shows what to install
// rather than an offline host.
func (d *Daemon) checkHost(ctx context.Context, logger *slog.Logger) {
	facts, err := d.Host.Collect(ctx)
	if err != nil {
		return
	}
	if err := facts.Validate(); err != nil {
		logger.Warn("host is not ready for sessions", slog.Any("error", err))
	}
}
