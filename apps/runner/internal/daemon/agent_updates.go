package daemon

import (
	"context"
	"log/slog"
	"time"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// agentUpdateAfterBoot is how long `run` waits before the first round of
// agent updates: long enough that a boot, an adoption and the first dial are
// not competing with a download, short enough that a host that was off when
// a model shipped is current within the minute it comes back. The runner's
// own update check never overlaps a round: both take Daemon.downloads.
const agentUpdateAfterBoot = 30 * time.Second

// agentUpdateLoop keeps the agent CLIs on the host current: every installed
// agent's own updater, shortly after boot and every AgentUpdateInterval
// after. A CLI a release behind is refused by its vendor the day a model
// needs the newer one, and the person finds out in the session's terminal —
// so this runs whether or not anyone is watching. A failure is logged and
// retried at the next tick; the CLI it failed on is still the one it was.
func (d *Daemon) agentUpdateLoop(ctx context.Context, logger *slog.Logger) {
	timer := time.NewTimer(agentUpdateAfterBoot)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		d.updateAgents(ctx, logger)
		timer.Reset(hostdomain.AgentUpdateInterval)
	}
}

func (d *Daemon) runAgentUpdaters(ctx context.Context) []hostdomain.AgentUpdate {
	if !d.downloads.take(ctx) {
		return nil
	}
	// Deferred: a bug in one round must not hold back every later update.
	defer d.downloads.release()
	return d.Host.UpdateAgents(ctx)
}

func (d *Daemon) updateAgents(ctx context.Context, logger *slog.Logger) {
	for _, result := range d.runAgentUpdaters(ctx) {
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
