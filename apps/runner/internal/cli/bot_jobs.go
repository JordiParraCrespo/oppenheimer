package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// A bot's jobs on the local socket (`opp job …`, which is `runner bot job …`):
// the bot's turn and its jobs run with OPPENHEIMER_BOT naming the home, so a
// job is always its own bot's. Anything that can reach the socket runs as
// the runner's account already, as a turn does.

// jobStartRequest is `opp job start`'s body.
type jobStartRequest struct {
	Bot     string   `json:"bot"`
	Turn    string   `json:"turn,omitempty"`
	Name    string   `json:"name"`
	Command []string `json:"command"`
	Publish []string `json:"publish,omitempty"`
}

// jobLogMax is how much of a job's log `opp job logs` prints, from the end.
const jobLogMax = 64 * 1024

// botJobRoutes mounts `opp job`'s routes on the local socket.
func (a *App) botJobRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/bots/{home}/jobs", func(w http.ResponseWriter, r *http.Request) error {
		var in jobStartRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		job, err := a.Host.StartJob(r.Context(), hostdomain.BotJobStart{
			Home: r.PathValue("home"), Bot: in.Bot, Turn: in.Turn, Name: in.Name, Command: in.Command, Publish: in.Publish,
		})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, job)
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs", func(w http.ResponseWriter, r *http.Request) error {
		jobs, err := a.Host.Jobs(r.PathValue("home"))
		if err != nil {
			return err
		}
		if jobs == nil {
			jobs = []hostdomain.BotJob{}
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs/{id}", func(w http.ResponseWriter, r *http.Request) error {
		job, err := a.Host.Job(r.PathValue("home"), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, job)
	})
	router.HandleFunc("GET /v1/bots/{home}/jobs/{id}/log", func(w http.ResponseWriter, r *http.Request) error {
		log, err := a.Host.JobLog(r.PathValue("home"), r.PathValue("id"), jobLogMax)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]string{"log": log})
	})
	router.HandleFunc("POST /v1/bots/{home}/jobs/{id}/cancel", func(w http.ResponseWriter, r *http.Request) error {
		job, err := a.Host.CancelJob(r.PathValue("home"), r.PathValue("id"))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, job)
	})
}

// BotJobs is `opp job …` from inside a bot's turn or job.
type BotJobs struct {
	Delegation
	Home string
	Bot  string
	Turn string
}

// NewBotJobs reads which bot it runs for from the turn's environment.
func NewBotJobs(d Delegation) (BotJobs, error) {
	home := os.Getenv("OPPENHEIMER_BOT")
	if home == "" {
		return BotJobs{}, hostdomain.ErrBotJobInvalid.WithDetail("not inside a bot's turn: OPPENHEIMER_BOT is unset")
	}
	return BotJobs{Delegation: d, Home: home, Bot: os.Getenv("OPPENHEIMER_BOT_ID"), Turn: os.Getenv("OPPENHEIMER_BOT_TURN")}, nil
}

func (b BotJobs) path(rest string) string {
	return "/v1/bots/" + url.PathEscape(b.Home) + "/jobs" + rest
}

// Start starts a job and says how to follow it.
func (b BotJobs) Start(ctx context.Context, name string, publish, command []string) error {
	var job hostdomain.BotJob
	err := b.call(ctx, http.MethodPost, b.path(""), jobStartRequest{
		Bot: b.Bot, Turn: b.Turn, Name: name, Command: command, Publish: publish,
	}, &job)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(b.Out, "job %s started (%s). It keeps running after this turn; you are woken with its outcome when it ends.\n"+
		"Its output goes under $OPPENHEIMER_JOB_OUT; follow it with `opp job status %s` or `opp job logs %s`.\n",
		job.ID, job.Name, job.ID, job.ID)
	return err
}

// List prints the bot's jobs, newest first.
func (b BotJobs) List(ctx context.Context) error {
	var out struct {
		Jobs []hostdomain.BotJob `json:"jobs"`
	}
	if err := b.call(ctx, http.MethodGet, b.path(""), nil, &out); err != nil {
		return err
	}
	if len(out.Jobs) == 0 {
		_, err := fmt.Fprintln(b.Out, "no jobs")
		return err
	}
	tw := tabwriter.NewWriter(b.Out, 0, 0, 2, ' ', 0)
	p := newPrinter(tw)
	p.printf("ID\tNAME\tSTATE\tSTARTED\tCOMMAND\n")
	for _, job := range out.Jobs {
		p.printf("%s\t%s\t%s\t%s\t%s\n", job.ID, job.Name, describeState(job), job.StartedAt.Local().Format(time.DateTime), strings.Join(job.Command, " "))
	}
	if p.err != nil {
		return p.err
	}
	return tw.Flush()
}

// Status prints one job.
func (b BotJobs) Status(ctx context.Context, id string) error {
	var job hostdomain.BotJob
	if err := b.call(ctx, http.MethodGet, b.path("/"+url.PathEscape(id)), nil, &job); err != nil {
		return err
	}
	return b.printJob(job)
}

// Logs prints the end of a job's log.
func (b BotJobs) Logs(ctx context.Context, id string) error {
	var out struct {
		Log string `json:"log"`
	}
	if err := b.call(ctx, http.MethodGet, b.path("/"+url.PathEscape(id)+"/log"), nil, &out); err != nil {
		return err
	}
	_, err := fmt.Fprint(b.Out, out.Log)
	return err
}

// Cancel ends a running job.
func (b BotJobs) Cancel(ctx context.Context, id string) error {
	var job hostdomain.BotJob
	if err := b.call(ctx, http.MethodPost, b.path("/"+url.PathEscape(id)+"/cancel"), nil, &job); err != nil {
		return err
	}
	if job.Ended() {
		return b.printJob(job)
	}
	_, err := fmt.Fprintf(b.Out, "job %s is being cancelled; nothing it made is published\n", job.ID)
	return err
}

func (b BotJobs) printJob(job hostdomain.BotJob) error {
	p := newPrinter(b.Out)
	p.printf("job %s (%s): %s\n", job.ID, job.Name, describeState(job))
	p.printf("command: %s\n", strings.Join(job.Command, " "))
	p.printf("started: %s\n", job.StartedAt.Local().Format(time.DateTime))
	if job.EndedAt != nil {
		p.printf("ended:   %s (%s)\n", job.EndedAt.Local().Format(time.DateTime), job.EndedAt.Sub(job.StartedAt).Round(time.Second))
	}
	if len(job.Publish) > 0 {
		p.printf("publishes: %s\n", strings.Join(job.Publish, ", "))
	}
	return p.err
}

func describeState(job hostdomain.BotJob) string {
	state := string(job.State)
	if job.ExitCode != nil {
		state += fmt.Sprintf(" (exit %d)", *job.ExitCode)
	}
	if job.Reason != "" && job.State != hostdomain.BotJobCancelled {
		state += ": " + job.Reason
	}
	return state
}
