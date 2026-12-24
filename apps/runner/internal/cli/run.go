package cli

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"os"
	"slices"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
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
func (a *App) Run(ctx context.Context, logger *slog.Logger, opts RunOptions) error {
	release, err := Lock(a.Paths.Lock())
	if err != nil {
		return problem.ErrConflict.WithDetail("%v", err).WithCause(err)
	}
	defer release()

	// Before anything else that can fail: a new version that crashes here is
	// only rolled back if the crash was counted.
	stopped, rolledBack := a.noteBoot(ctx, logger)
	if rolledBack {
		return nil
	}
	defer stopped()

	// The daemon is the one process that looks for the host's running
	// devices: New offered only those RUNNER_DEVICES names (hostDevices).
	if a.Devices == nil {
		if a.Devices, err = hostDevices(true, a.setting(EnvDeviceScreenWidth)); err != nil {
			return err
		}
	}

	// A layout a newer runner wrote is refused whole; an older runner's one
	// identity moves into the registry before anything reads it.
	if _, err := a.Identities.Version(); err != nil {
		return err
	}
	migrated, err := a.Identities.Migrate()
	if err != nil {
		return err
	}
	if migrated {
		logger.Info("moved this host's identity into the per-account layout")
	}
	identity, err := a.Pairing.Identity()
	if err != nil {
		return err
	}
	logger.Info("runner starting",
		slog.String("version", a.Version),
		slog.String("controlPlane", identity.ControlPlaneURL),
		slog.String("channel", string(identity.Channel)))

	daemon := lifecycle.New(logger, opts.ShutdownTimeout)
	daemon.Add(a.parts(logger, opts)...)
	err = daemon.Run(ctx)
	logger.Info("runner stopped")
	return err
}

// parts is everything the daemon runs, in the order it starts; it stops in
// reverse, so nothing new comes in while what serves it is going.
func (a *App) parts(logger *slog.Logger, opts RunOptions) []lifecycle.Part {
	loop := func(run func(context.Context, *slog.Logger)) func(context.Context) error {
		return func(ctx context.Context) error {
			run(ctx, logger)
			return nil
		}
	}
	parts := []lifecycle.Part{
		lifecycle.Part{Name: "work folder", Start: func(context.Context) error {
			a.prepareWorkFolder(logger)
			return nil
		}},
		lifecycle.Part{Name: "sessions", Start: func(ctx context.Context) error {
			a.adoptSessions(ctx, logger)
			return nil
		}, Run: loop(a.sessionLoop), Stop: func(context.Context) error {
			// The children being ended because their parent did.
			a.Children.Settle()
			return nil
		}},
		lifecycle.Part{Name: "stray agents", Run: loop(a.strayWrapperLoop)},
	}
	idleAfter, idleProblem := IdleStop(a.setting(EnvIdleStop))
	if idleProblem != "" {
		logger.Warn("idle stop setting ignored", slog.String("problem", idleProblem), slog.Duration("after", idleAfter))
	}
	if idleAfter > 0 {
		parts = append(parts, lifecycle.Part{Name: "idle stop", Run: func(ctx context.Context) error {
			a.idleStopLoop(ctx, logger, idleAfter)
			return nil
		}})
	} else {
		logger.Info("idle sessions are never stopped", slog.String("by", EnvIdleStop))
	}
	if AgentUpdatesEnabled(a.setting(EnvAgentUpdates)) {
		parts = append(parts, lifecycle.Part{Name: "agent updates", Run: loop(a.agentUpdateLoop)})
	} else {
		logger.Info("agent updates are off", slog.String("by", EnvAgentUpdates))
	}
	// After the agent updates, so that it stops before them: they take turns
	// (App.downloads), and an update that is restarting this service holds its
	// turn until it is cancelled.
	if a.Updates != nil {
		a.Updates.WaitFor(hostActivity{sessions: a.Sessions, clients: a.Terminals})
		parts = append(parts, lifecycle.Part{Name: "updates", Run: loop(a.updateLoop)})
	}
	var listener net.Listener
	return append(parts,
		// One outbound socket per paired account, each redialled for as long
		// as this process lives. Sessions do not wait for them: tmux does not
		// care whether the control plane can see it.
		lifecycle.Part{Name: "links", Run: loop(a.identityLoop)},
		lifecycle.Part{Name: "host check", Start: func(ctx context.Context) error {
			a.checkHost(ctx, logger)
			return nil
		}},
		lifecycle.Part{
			Name: "local socket", Critical: true,
			Start: func(ctx context.Context) (err error) {
				if listener, err = a.listen(ctx); err == nil {
					logger.Info("local socket ready", slog.String("socket", a.Paths.Socket()))
				}
				return err
			},
			Run: func(ctx context.Context) error {
				return httpx.Serve(ctx, logger, httpx.ServerOptions{
					Listener:          listener,
					ShutdownTimeout:   socketDrain,
					ReadHeaderTimeout: 10 * time.Second,
					IdleTimeout:       120 * time.Second,
				}, a.localRouter(opts.ErrorTypeBaseURL, logger))
			},
		},
	)
}

// socketDrain is how long the local socket's last requests get to answer once
// they are cancelled.
const socketDrain = 3 * time.Second

func (a *App) prepareWorkFolder(logger *slog.Logger) {
	// Every boot, not only at pairing: a host paired before the runner knew to
	// ask gets the opt-out the first time it starts, a default root no session
	// has made yet is created to hold it, and a workspace root the user
	// emptied by hand gets it back.
	if err := ExcludeFromIndexing(a.Paths.Workspaces); err != nil {
		logger.Warn("could not keep the workspaces out of the desktop search index",
			slog.String("dir", a.Paths.Workspaces), slog.Any("error", err))
	}
	if a.WorkFolder == nil {
		return
	}
	// The work folder says which layout it is on before anything is made in
	// it.
	if err := a.WorkFolder.Init(); err != nil {
		logger.Warn("could not prepare the work folder",
			slog.String("dir", a.Paths.Workspaces), slog.Any("error", err))
	}
	// Every level's README.md and AGENTS.md, for a folder an older runner
	// made and for anything that changed while none was running.
	a.WorkFolder.WriteGuides()
}

// adoptSessions takes back over the sessions that outlived the last process
// in tmux, before anything else looks at them.
func (a *App) adoptSessions(ctx context.Context, logger *slog.Logger) {
	if adopted, err := a.Sessions.Adopt(ctx); err != nil {
		logger.Warn("could not adopt sessions", slog.Any("error", err))
	} else if len(adopted) > 0 {
		logger.Info("sessions adopted", slog.Int("count", len(adopted)))
	}
	a.claimUnowned(logger)
	if orphans, err := a.Sessions.Orphans(ctx); err == nil && len(orphans) > 0 {
		logger.Warn("tmux sessions this runner does not recognise", slog.Any("sessions", orphans))
	}
}

// checkHost logs what keeps this host from running sessions. Not fatal: a
// host missing tmux still reports, and the console shows what to install
// rather than an offline host.
func (a *App) checkHost(ctx context.Context, logger *slog.Logger) {
	facts, err := a.Host.Collect(ctx)
	if err != nil {
		return
	}
	if err := facts.Validate(); err != nil {
		logger.Warn("host is not ready for sessions", slog.Any("error", err))
	}
}

// listen opens the Unix socket 0600. A stale socket from a killed runner is
// replaced: the lock above already proved no other runner is alive.
//
// Its directory, and the home above it, are made private first (see
// privateDirectory): that is what closes the window between Listen and the
// Chmod after it, which stays as defence in depth.
func (a *App) listen(ctx context.Context) (net.Listener, error) {
	for _, dir := range []string{a.Paths.Home, a.Paths.Run()} {
		if err := privateDirectory(dir); err != nil {
			return nil, err
		}
	}
	socket := a.Paths.Socket()
	if err := os.Remove(socket); err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	var config net.ListenConfig
	listener, err := config.Listen(ctx, "unix", socket)
	if err != nil {
		return nil, err
	}
	if err := os.Chmod(socket, 0o600); err != nil {
		_ = listener.Close()
		return nil, err
	}
	return listener, nil
}

// localRouter is the runner's only HTTP surface, on the local socket: the
// credential helper asks it for tokens, and nothing off this host can reach it.
func (a *App) localRouter(errorTypeBaseURL string, logger *slog.Logger) http.Handler {
	problems := &problem.Writer{TypeBaseURL: errorTypeBaseURL, Logger: logger}
	router := httpx.NewRouter(problems)
	router.Use(httpx.RequestID(), httpx.Recover(problems, logger), httpx.MaxBytes(1<<20))

	router.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": a.Version})
	})
	router.HandleFunc("GET /v1/host", func(w http.ResponseWriter, r *http.Request) error {
		facts, err := a.Host.Collect(r.Context())
		if err != nil {
			return err
		}
		ready := facts.Validate()
		payload := map[string]any{"facts": facts, "ready": ready == nil}
		if ready != nil {
			payload["blocker"] = ready.Error()
		}
		return httpx.WriteJSON(w, http.StatusOK, payload)
	})
	router.HandleFunc("GET /v1/sessions", func(w http.ResponseWriter, r *http.Request) error {
		// A session that could not be refreshed is listed as last seen.
		sessions, _ := a.Sessions.RefreshAll(r.Context())
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
	})
	router.HandleFunc("GET /v1/sessions/{id}", func(w http.ResponseWriter, r *http.Request) error {
		session, err := a.Sessions.Refresh(r.Context(), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, session)
	})
	router.HandleFunc("GET /v1/sessions/{id}/attach", a.localAttach)
	// A session's agent starts, tells and waits on children (delegate.go).
	a.delegateRoutes(router)
	// A session's agent shows the person a file in its chat (share.go).
	a.shareRoutes(router)
	// A bot's turn starts and follows its jobs (bot_jobs.go).
	a.botJobRoutes(router)
	// A bot's turn calls Oppenheimer's tools (bot_tools.go).
	a.botToolRoutes(router)
	a.visualRoutes(router)
	a.notifyRoutes(router)
	a.watchRoutes(router)
	a.wakeRoutes(router)
	router.HandleFunc("POST /v1/credentials", func(w http.ResponseWriter, r *http.Request) error {
		// The token comes from the control plane, per session and per
		// repository, over the link. A 404 is the helper's "I have none":
		// no link, no session id in the environment, or a refusal.
		var request map[string]string
		if err := httpx.DecodeJSON(r, &request); err != nil {
			return err
		}
		logger.Info("credential requested",
			slog.String("session", request["session"]),
			slog.String("host", request["host"]))
		if a.links == nil || request["host"] != "github.com" {
			return problem.ErrNotFound.WithDetail("this runner has no credential for %s", request["host"])
		}
		// path is the repository, `owner/name.git`, which git sends only
		// where it is told to (sessionEnv, the git adapter): what picks
		// the checkout in a session over several repositories. The token
		// is asked for on the session's own account's link.
		token, err := a.links.credentials(r.Context(), request["session"], request["path"])
		if err != nil {
			return problem.ErrNotFound.WithDetail("no credential for this session: %v", err)
		}
		// GitHub's installation tokens go over HTTPS basic auth with this
		// fixed username; the token is the password and is never logged.
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"username": "x-access-token", "password": token})
	})
	router.HandleFunc("GET /v1/updates", func(w http.ResponseWriter, _ *http.Request) error {
		if a.Updates == nil {
			return upddomain.ErrBlocked.WithDetail("this host is not paired")
		}
		state, err := a.Updates.State()
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, state)
	})
	return router
}

// sessionLoop keeps every live session's state fresh. It polls slowly: with
// no client attached nobody is watching a dot change, and `capture-pane` on a
// busy host is not free. Each tick is one `list-panes` for the whole host plus
// one `capture-pane` per live session, and writes the session map only when a
// state changed.
//
// An agent seen to block is looked at again when its confirmation is due
// rather than a whole interval on: that second look is what tells the person.
//
// The first look is taken as soon as the links are made (awaitLinks), not an
// interval later: the sessions just adopted read unknown until then.
func (a *App) sessionLoop(ctx context.Context, logger *slog.Logger) {
	refresh := func() {
		if _, err := a.Sessions.RefreshAll(ctx); err != nil {
			logger.Warn("could not refresh every session", slog.Any("error", err))
		}
	}
	a.awaitLinks(ctx)
	refresh()
	timer := time.NewTimer(nextSessionLook(a.Sessions.NextConfirmation()))
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		refresh()
		timer.Reset(nextSessionLook(a.Sessions.NextConfirmation()))
		// A kept session the host's reboot stopped is brought back.
		for _, session := range a.Sessions.RecoverKept(ctx) {
			logger.Info("kept session restarted after a reboot", slog.String("session", session.ID))
		}
		// A session that continues a cloud one learns the name its agent gave
		// the conversation, which its transcript is read by.
		a.Sessions.FindTeleported()
		// A session whose agent serves its conversation (OpenCode) keeps the
		// one its own process works in, which its chat shows.
		a.Sessions.FindServedConversations(ctx)
		// A Claude Code session keeps the conversation its agent says it is
		// in, which `/clear` or `/resume` moves on from the one it launched.
		a.Sessions.FindReportedConversations()
		// A session started with no task is named from the first message
		// typed into its agent, read off the agent's own transcript.
		a.Sessions.ReportFirstPrompts()
		// What each session's agent spent, read off its own transcript,
		// once a minute, whether or not anyone is attached.
		a.Sessions.ReportUsage()
	}
}

// awaitLinks waits until every paired account has its link made, dialled or
// not: what a look sees change is reported once, to the session's own
// account's link, and is lost when there is none yet to hold it. A link that
// is never made costs one interval.
func (a *App) awaitLinks(ctx context.Context) {
	if a.links == nil || a.Identities == nil {
		return
	}
	a.Sessions.SetPublisher(a.links)
	identities, _ := a.Identities.All()
	made := func() bool {
		return !slices.ContainsFunc(identities, func(identity pairdomain.Identity) bool {
			return !identity.Revoked() && a.links.get(identity.Account()) == nil
		})
	}
	ctx, cancel := context.WithTimeout(ctx, sessionLoopInterval)
	defer cancel()
	for !made() {
		select {
		case <-ctx.Done():
			return
		case <-time.After(20 * time.Millisecond):
		}
	}
}

// sessionLoopInterval is how often every live session is looked at.
const sessionLoopInterval = 10 * time.Second

// nextSessionLook is when the loop looks again: when the earliest block still
// to be confirmed is due, if that is sooner than the usual interval. Never
// sooner than a second, so a session whose screen cannot be read does not
// spin the loop.
func nextSessionLook(due time.Duration, pending bool) time.Duration {
	if !pending {
		return sessionLoopInterval
	}
	return min(max(due, time.Second), sessionLoopInterval)
}

// strayWrapperInterval is how often the runner looks for agents whose
// session is over but whose process is still running.
const strayWrapperInterval = 5 * time.Minute

// strayWrapperLoop ends, at boot and every strayWrapperInterval, the agents
// still running for a session that is closed, stopped or has no tmux
// session: what a close that could not end its agent (or a runner from
// before closes did) left behind. Only wrappers this runner started are
// ever looked at.
func (a *App) strayWrapperLoop(ctx context.Context, logger *slog.Logger) {
	ticker := time.NewTicker(strayWrapperInterval)
	defer ticker.Stop()
	for {
		ended, err := a.Sessions.EndStrayWrappers(ctx)
		if err != nil {
			logger.Warn("could not end every stray agent", slog.Any("error", err))
		}
		for _, w := range ended {
			logger.Info("ended an agent that outlived its session",
				slog.String("session", w.SessionID), slog.Int("pid", w.Pid), slog.Int("group", w.Group))
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// idleStopInterval is how often the runner looks for sessions idle past
// their window. A session stops up to this long after it is due.
const idleStopInterval = 5 * time.Minute

// idleStopLoop stops, every idleStopInterval, the sessions whose agent has
// been done or at its prompt, unwatched, for longer than after: what frees a
// host of the agents nobody came back to, each one open away from resuming.
func (a *App) idleStopLoop(ctx context.Context, logger *slog.Logger, after time.Duration) {
	ticker := time.NewTicker(idleStopInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		for _, session := range a.Sessions.StopIdle(ctx, after) {
			logger.Info("stopped an idle session",
				slog.String("session", session.ID), slog.String("agent", string(session.Agent)),
				slog.Duration("idle_after", after))
		}
	}
}

// agentUpdateAfterBoot is how long `run` waits before the first round of
// agent updates: long enough that a boot, an adoption and the first dial are
// not competing with a download, short enough that a host that was off when
// a model shipped is current within the minute it comes back. The runner's
// own update check never overlaps a round: both take App.downloads.
const agentUpdateAfterBoot = 30 * time.Second

// agentUpdateLoop keeps the agent CLIs on the host current: every installed
// agent's own updater, shortly after boot and every AgentUpdateInterval
// after. A CLI a release behind is refused by its vendor the day a model
// needs the newer one, and the person finds out in the session's terminal —
// so this runs whether or not anyone is watching. A failure is logged and
// retried at the next tick; the CLI it failed on is still the one it was.
func (a *App) agentUpdateLoop(ctx context.Context, logger *slog.Logger) {
	timer := time.NewTimer(agentUpdateAfterBoot)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		a.updateAgents(ctx, logger)
		timer.Reset(hostdomain.AgentUpdateInterval)
	}
}

func (a *App) updateAgents(ctx context.Context, logger *slog.Logger) {
	a.downloads.Lock()
	results := a.Host.UpdateAgents(ctx)
	a.downloads.Unlock()
	for _, result := range results {
		attrs := []any{slog.String("agent", result.Tool), slog.String("from", result.From), slog.String("to", result.To)}
		switch result.Outcome {
		case hostdomain.AgentUpdated:
			logger.Info("agent updated", attrs...)
		case hostdomain.AgentUpdateFailed:
			logger.Warn("agent update failed", append(attrs, slog.String("detail", result.Detail))...)
		case hostdomain.AgentCurrent:
			logger.Debug("agent is current", attrs...)
		}
	}
}

// SelfCheck is what a staged binary runs before it is allowed to become the
// service: it proves this build can resolve its layout, read its identity and
// report a version on this machine's OS and architecture. A wrong-arch or
// truncated binary never reaches this code, which is the point.
func (a *App) SelfCheck(ctx context.Context) ([]byte, error) {
	report := map[string]any{
		"version": a.Version,
		"home":    a.Paths.Home,
		"target":  a.target(),
	}
	facts, err := a.Host.Collect(ctx)
	if err != nil {
		return nil, err
	}
	report["platform"] = facts.Platform
	report["supported"] = facts.Platform.Supported()
	if identity, err := a.Pairing.Identity(); err == nil {
		report["host"] = identity.HostID
		report["channel"] = identity.Channel
	} else {
		report["host"] = "unpaired"
	}
	if !facts.Platform.Supported() {
		return nil, hostdomain.ErrPlatformUnsupported.WithDetail(
			"this build will not run sessions on %s; supported: %s", facts.Platform, hostdomain.SupportedPlatforms())
	}
	return json.MarshalIndent(report, "", "  ")
}
