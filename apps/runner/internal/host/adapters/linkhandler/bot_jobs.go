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

func cut(text string, max int) string {
	runes := []rune(strings.ToValidUTF8(text, "�"))
	if len(runes) <= max {
		return string(runes)
	}
	return string(runes[:max-1]) + "…"
}
