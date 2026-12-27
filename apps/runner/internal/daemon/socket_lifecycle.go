package daemon

import (
	"context"
	"net/http"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// lifecycleRoutes mounts what a person does to sessions from a shell on the
// host. While the daemon runs, it is the one process that changes them.
//
// A create goes with the command that asked for it, so Ctrl-C ends a clone.
// The rest finish what they began: an agent that closes its own session dies
// with the command half way through, and its branch still has to be pushed.
func (d *Daemon) lifecycleRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.CreateRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		session, err := d.Sessions.Create(r.Context(), sessionsapp.CreateInput{
			Repo: in.Repo, Remote: in.Remote, BaseBranch: in.Base, Branch: in.Branch, Existing: in.Existing,
			Name: in.Name, Agent: sessionsdomain.Agent(in.Agent), Owner: in.Account,
		})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, session)
	})
	router.HandleFunc("POST /v1/sessions/{id}/restart", func(w http.ResponseWriter, r *http.Request) error {
		session, err := d.Sessions.Restart(context.WithoutCancel(r.Context()), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, session)
	})
	router.HandleFunc("POST /v1/sessions/{id}/close", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.CloseRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		session, err := d.Sessions.Close(context.WithoutCancel(r.Context()), r.PathValue("id"),
			sessionsapp.CloseInput{Push: in.Push, Force: in.Force})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, session)
	})
	router.HandleFunc("POST /v1/sessions/{id}/windows", func(w http.ResponseWriter, r *http.Request) error {
		window, err := d.Sessions.OpenWindow(context.WithoutCancel(r.Context()), r.PathValue("id"), sessionsapp.WindowInput{})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, window)
	})
	router.HandleFunc("POST /v1/sessions/end", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.EndRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		end := d.Sessions.EndAll
		if in.Account != "" {
			end = d.Sessions.ForAccount(in.Account, nil).EndAll
		}
		ended, err := end(context.WithoutCancel(r.Context()))
		out := localapi.Ended{Sessions: ended}
		if err != nil {
			// Beside the ones it did end, which the person is told of too.
			out.Failed = err.Error()
		}
		return httpx.WriteJSON(w, http.StatusOK, out)
	})
}
