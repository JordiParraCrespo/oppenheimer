package daemon

import (
	"net/http"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// jobLogMax is how much of a job's log `opp job logs` prints, from the end.
const jobLogMax = 64 * 1024

// botJobRoutes mounts `opp job`'s routes on the local socket.
func (d *Daemon) botJobRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/bots/{home}/jobs", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.JobStartRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		job, err := d.Host.StartJob(r.Context(), hostdomain.BotJobStart{
			Home: r.PathValue("home"), Bot: in.Bot, Turn: in.Turn, Name: in.Name, Command: in.Command, Publish: in.Publish,
		})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, job)
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs", func(w http.ResponseWriter, r *http.Request) error {
		jobs, err := d.Host.Jobs(r.PathValue("home"))
		if err != nil {
			return err
		}
		if jobs == nil {
			jobs = []hostdomain.BotJob{}
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs/{id}", func(w http.ResponseWriter, r *http.Request) error {
		job, err := d.Host.Job(r.PathValue("home"), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, job)
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs/{id}/log", func(w http.ResponseWriter, r *http.Request) error {
		log, err := d.Host.JobLog(r.PathValue("home"), r.PathValue("id"), jobLogMax)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"log": log})
	})
	router.HandleFunc("POST /v1/bots/{home}/jobs/{id}/cancel", func(w http.ResponseWriter, r *http.Request) error {
		job, err := d.Host.CancelJob(r.PathValue("home"), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, job)
	})
}

// botToolRoutes mounts the tools' routes on the local socket.
func (d *Daemon) botToolRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/bots/{home}/tools/list", func(w http.ResponseWriter, r *http.Request) error {
		tools, err := d.BotTools.List(r.Context(), r.PathValue("home"))
		if err != nil {
			return err
		}
		if tools == nil {
			tools = []link.BotToolListedTools{}
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"tools": tools})
	})
	router.HandleFunc("POST /v1/bots/{home}/tools/call", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.ToolCallRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		result, err := d.BotTools.Call(r.Context(), r.PathValue("home"), in.Name, in.Arguments, in.ToolUseID)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, result)
	})
}
