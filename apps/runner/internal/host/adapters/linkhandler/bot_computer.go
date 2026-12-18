package linkhandler

import (
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

// laneBotComputer is a lane of its own: walking a large home delays the next
// look, never a turn.
const laneBotComputer = "bot:computer"

// botComputerLook is `bot.computer.look`: what the Computer tab shows of a
// home, answered `bot.computer.view`.
func (h *Handler) botComputerLook(m link.BotComputerLook) {
	view, err := h.host.BotComputer(m.Home, link.BotComputerEntriesMax, link.BotComputerJobsMax)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	entries := make([]link.BotComputerEntry, 0, len(view.Entries))
	for _, entry := range view.Entries {
		entries = append(entries, link.BotComputerEntry{Path: entry.Path, Bytes: entry.Bytes, ModifiedAt: entry.Modified})
	}
	jobs := make([]link.BotComputerJob, 0, len(view.Jobs))
	for _, job := range view.Jobs {
		jobs = append(jobs, computerJob(job))
	}
	reply := link.BotComputerView{
		Type: link.TypeBotComputerView, CommandID: m.CommandID,
		LaidOut: view.LaidOut, Entries: entries, Truncated: view.Truncated, Jobs: jobs,
	}
	// The view is one frame: a home of long paths is cut until it fits,
	// rather than dropped by the link and waited out by the control plane.
	for len(reply.Entries) > 0 && !fitsFrame(reply) {
		reply.Entries = reply.Entries[:len(reply.Entries)*3/4]
		reply.Truncated = true
	}
	if err := h.port.Send(reply); err != nil {
		h.port.Fail(m.CommandID, err)
	}
}

// botComputerRead is `bot.computer.read`: a file's start or a job log's end,
// answered `bot.computer.file`.
func (h *Handler) botComputerRead(m link.BotComputerRead) {
	var (
		file domain.BotComputerFile
		err  error
	)
	if m.Job != "" {
		file, err = h.host.BotComputerJobLog(m.Home, m.Job, link.BotComputerFileMaxChars)
	} else {
		file, err = h.host.BotComputerFile(m.Home, m.Path, link.BotComputerFileMaxChars)
	}
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	if err := h.port.Send(link.BotComputerFile{
		Type: link.TypeBotComputerFile, CommandID: m.CommandID,
		Text: file.Text, Bytes: file.Bytes, Truncated: file.Truncated, Binary: file.Binary,
	}); err != nil {
		h.port.Fail(m.CommandID, err)
	}
}

func computerJob(job domain.BotJob) link.BotComputerJob {
	var ended *time.Time
	if job.EndedAt != nil {
		at := job.EndedAt.UTC()
		ended = &at
	}
	return link.BotComputerJob{
		ID: job.ID, Name: job.Name, Command: commandLine(job.Command),
		State: string(job.State), StartedAt: job.StartedAt.UTC(), EndedAt: ended,
		ExitCode: job.ExitCode, Reason: wiretext.Cut(job.Reason, 500, "…"),
	}
}
