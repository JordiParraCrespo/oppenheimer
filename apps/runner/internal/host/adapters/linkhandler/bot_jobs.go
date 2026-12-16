package linkhandler

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// jobSweepEvery is how often the runner looks at its bots' running jobs.
const jobSweepEvery = 2 * time.Second

var turnID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// watchJobs settles the bots' jobs for as long as the runner lives, the link
// up or not: a job ends on its own time. Each end is told to the control
// plane once a link takes it, then its backup follows.
func (h *Handler) watchJobs(ctx context.Context) {
	ticker := time.NewTicker(jobSweepEvery)
	defer ticker.Stop()
	for {
		h.host.SweepJobs(ctx, h.reportJob)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// jobRetellWindow is how far back a new link tells the jobs' ends again.
const jobRetellWindow = time.Hour

// retellJobs tells a new link the ends of the last hour's jobs again: one
// told on the link before may have been queued and dropped with it. The
// control plane keys a job's wake by its id, so a repeat wakes nobody.
func (h *Handler) retellJobs() {
	for _, end := range h.host.RecentJobEnds(time.Now().Add(-jobRetellWindow)) {
		end.Backup = nil
		_ = h.reportJob(end)
	}
}

func (h *Handler) reportJob(end domain.BotJobEnd) error {
	job := end.Job
	var turn *string
	if turnID.MatchString(job.Turn) {
		turn = &job.Turn
	}
	published := end.Published
	if published == nil {
		published = []string{}
	}
	err := h.port.Send(link.BotJobEnded{
		Type: link.TypeBotJobEnded, Bot: job.Bot, Turn: turn,
		Job: link.BotJobEndedJob{
			ID: job.ID, Name: job.Name, Command: commandLine(job.Command), State: string(job.State),
			ExitCode: job.ExitCode, DurationMs: end.Duration().Milliseconds(), Reason: cut(job.Reason, 500),
			Published: published, LogTail: end.LogTail,
		},
	})
	if err != nil {
		return err
	}
	h.sendBackup(end.Backup)
	return nil
}

// commandLine is the job's command as one line for the person, cut to fit.
func commandLine(argv []string) string {
	return cut(strings.Join(argv, " "), 1_000)
}

// cut shortens text to max UTF-16 units, as the control plane's schema
// counts them, so an emoji-heavy command still fits its frame.
func cut(text string, max int) string {
	text = strings.ToValidUTF8(text, "\uFFFD")
	if utf16Len(text) <= max {
		return text
	}
	units := 0
	for i, r := range text {
		units += utf16Len(string(r))
		if units > max-1 {
			return text[:i] + "…"
		}
	}
	return text
}

func utf16Len(text string) int {
	n := 0
	for _, r := range text {
		n++
		if r > 0xFFFF {
			n++
		}
	}
	return n
}
