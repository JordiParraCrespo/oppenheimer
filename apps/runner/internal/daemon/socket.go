package daemon

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	upddomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/updates/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// socketDrain is how long the local socket's last requests get to answer once
// they are cancelled.
const socketDrain = 3 * time.Second

// listen opens the Unix socket 0600. A stale socket from a killed runner is
// replaced: the lock above already proved no other runner is alive.
//
// Its directory, and the home above it, are made private first (see
// layout.PrivateDirectory): that is what closes the window between Listen and the
// Chmod after it, which stays as defence in depth.
func (d *Daemon) listen(ctx context.Context) (net.Listener, error) {
	for _, dir := range []string{d.Paths.Home, d.Paths.Run()} {
		if err := layout.PrivateDirectory(dir); err != nil {
			return nil, err
		}
	}
	socket := d.Paths.Socket()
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

// LocalRouter is the runner's only HTTP surface, on the local socket: the
// credential helper asks it for tokens, and nothing off this host can reach it.
func (d *Daemon) LocalRouter(errorTypeBaseURL string, logger *slog.Logger) http.Handler {
	problems := &problem.Writer{TypeBaseURL: errorTypeBaseURL, Logger: logger}
	router := httpx.NewRouter(problems)
	router.Use(httpx.RequestID(), httpx.Recover(problems, logger), httpx.MaxBytes(1<<20))

	router.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": d.Version})
	})
	router.HandleFunc("GET /v1/host", func(w http.ResponseWriter, r *http.Request) error {
		facts, err := d.Host.Collect(r.Context())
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
		sessions, _ := d.Sessions.RefreshAll(r.Context())
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
	})
	router.HandleFunc("GET /v1/sessions/{id}", func(w http.ResponseWriter, r *http.Request) error {
		session, err := d.Sessions.Refresh(r.Context(), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, session)
	})
	router.HandleFunc("GET /v1/sessions/{id}/attach", d.localAttach)
	d.healthRoutes(router)
	// `runner sessions create|restart|close|window`, `uninstall` and `unpair`.
	d.lifecycleRoutes(router)
	// A session's agent starts, tells and waits on children.
	d.delegateRoutes(router)
	// A session's agent shows the person a file in its chat.
	d.shareRoutes(router)
	// A bot's turn starts and follows its jobs.
	d.botJobRoutes(router)
	// A bot's turn calls Oppenheimer's tools.
	d.botToolRoutes(router)
	d.visualRoutes(router)
	d.notifyRoutes(router)
	d.watchRoutes(router)
	d.wakeRoutes(router)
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
		if d.links == nil || request["host"] != "github.com" {
			return problem.ErrNotFound.WithDetail("this runner has no credential for %s", request["host"])
		}
		// path is the repository, `owner/name.git`, which git sends only
		// where it is told to (cli/environ.go, the git adapter): what picks
		// the checkout in a session over several repositories. The token
		// is asked for on the session's own account's link.
		token, err := d.links.credentials(r.Context(), request["session"], request["path"])
		if err != nil {
			return problem.ErrNotFound.WithDetail("no credential for this session: %v", err)
		}
		// GitHub's installation tokens go over HTTPS basic auth with this
		// fixed username; the token is the password and is never logged.
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"username": "x-access-token", "password": token})
	})
	router.HandleFunc("GET /v1/updates", func(w http.ResponseWriter, _ *http.Request) error {
		if d.Updates == nil {
			return upddomain.ErrBlocked.WithDetail("this host is not paired")
		}
		state, err := d.Updates.State()
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, state)
	})
	return router
}
