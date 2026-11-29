package linkhandler

// `host.exec`: one program run for a bot, through the host
// service, which reads this host's own policy first. Answered with
// `host.exec.result`, or `command.failed` with an EXEC_* code.

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

func (h *Handler) exec(ctx context.Context, m link.HostExec) {
	if ran, ok := h.execs.Get(m.CommandID); ok {
		_ = h.port.Send(ran)
		return
	}
	result, err := h.host.Exec(ctx, domain.ExecRequest{
		Argv: m.Argv, Dir: m.Cwd, Home: m.Home,
		Timeout: time.Duration(m.TimeoutSeconds) * time.Second,
		Limit:   link.ExecOutputMaxBytes,
	})
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	ran := link.HostExecResult{
		Type: link.TypeHostExecResult, CommandID: m.CommandID,
		ExitCode: result.ExitCode, TimedOut: result.TimedOut,
		Stdout: result.Stdout, Stderr: result.Stderr,
		StdoutTruncated: result.StdoutTruncated, StderrTruncated: result.StderrTruncated,
		Cwd: result.Dir, DurationMs: result.Duration.Milliseconds(),
	}
	h.execs.Put(m.CommandID, ran)
	_ = h.port.Send(ran)
}
