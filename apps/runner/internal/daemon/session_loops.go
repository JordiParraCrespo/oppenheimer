package daemon

import (
	"context"
	"log/slog"
	"slices"
	"time"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
)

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
func (d *Daemon) sessionLoop(ctx context.Context, logger *slog.Logger) {
	refresh := func() {
		if _, err := d.Sessions.RefreshAll(ctx); err != nil {
			logger.Warn("could not refresh every session", slog.Any("error", err))
		}
	}
	d.awaitLinks(ctx)
	refresh()
	timer := time.NewTimer(nextSessionLook(d.Sessions.NextConfirmation()))
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		refresh()
		timer.Reset(nextSessionLook(d.Sessions.NextConfirmation()))
		// A kept session the host's reboot stopped is brought back.
		for _, session := range d.Sessions.RecoverKept(ctx) {
			logger.Info("kept session restarted after a reboot", slog.String("session", session.ID))
		}
		// A session that continues a cloud one learns the name its agent gave
		// the conversation, which its transcript is read by.
		d.Sessions.FindTeleported()
		// A session whose agent serves its conversation (OpenCode) keeps the
		// one its own process works in, which its chat shows.
		d.Sessions.FindServedConversations(ctx)
		// A Claude Code session keeps the conversation its agent says it is
		// in, which `/clear` or `/resume` moves on from the one it launched.
		d.Sessions.FindReportedConversations()
		// A session started with no task is named from the first message
		// typed into its agent, read off the agent's own transcript.
		d.Sessions.ReportFirstPrompts()
		// What each session's agent spent, read off its own transcript,
		// once a minute, whether or not anyone is attached.
		d.Sessions.ReportUsage()
	}
}

// awaitLinks waits until every paired account has its link made, dialled or
// not: what a look sees change is reported once, to the session's own
// account's link, and is lost when there is none yet to hold it. A link that
// is never made costs one interval.
func (d *Daemon) awaitLinks(ctx context.Context) {
	if d.links == nil || d.Identities == nil {
		return
	}
	d.Sessions.SetPublisher(d.links)
	identities, _ := d.Identities.All()
	made := func() bool {
		return !slices.ContainsFunc(identities, func(identity pairdomain.Identity) bool {
			return !identity.Revoked() && d.links.get(identity.Account()) == nil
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
func (d *Daemon) strayWrapperLoop(ctx context.Context, logger *slog.Logger) {
	ticker := time.NewTicker(strayWrapperInterval)
	defer ticker.Stop()
	for {
		ended, err := d.Sessions.EndStrayWrappers(ctx)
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
func (d *Daemon) idleStopLoop(ctx context.Context, logger *slog.Logger, after time.Duration) {
	ticker := time.NewTicker(idleStopInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		for _, session := range d.Sessions.StopIdle(ctx, after) {
			logger.Info("stopped an idle session",
				slog.String("session", session.ID), slog.String("agent", string(session.Agent)),
				slog.Duration("idle_after", after))
		}
	}
}
