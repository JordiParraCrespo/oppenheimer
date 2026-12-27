package daemon

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// eventRetry is how often event batches the link refused while it stayed up —
// a full control queue — are offered to it again.
const eventRetry = 5 * time.Second

// retryEvents offers the link, for as long as the daemon lives, the event
// batches it refused while it stayed up; a reconnect resends on its own.
func (h *linkHandler) retryEvents(ctx context.Context) {
	ticker := time.NewTicker(eventRetry)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			h.reporter.Retry()
		}
	}
}

// SessionChanged is the session service's publisher: an observed state is a
// log entry the control plane folds the sidebar dot from.
func (h *linkHandler) SessionChanged(session sessionsdomain.Session) {
	if h.reporter == nil {
		return
	}
	switch session.State {
	case sessionsdomain.StateStopped:
		h.mu.Lock()
		ordered := h.decided[session.ID]
		delete(h.decided, session.ID)
		h.mu.Unlock()
		if session.Unfinished != nil {
			// Stopped before it was made. The control plane may not have heard of
			// its terminal yet, and sends a create that never started again; or
			// hears of it only after recording the stop, and would show it running.
			// So it is told both, whoever asked, in the order that ends stopped.
			h.started(session)
		} else if ordered {
			// One action, one entry: the control plane recorded the stop it ordered.
			return
		}
		h.reporter.Append(session.ID, "session.stopped", map[string]any{"source": "host"})
	case sessionsdomain.StateClosed:
		h.reporter.Append(session.ID, "session.closed", map[string]any{"dirty": session.Dirty})
	default:
		payload := map[string]any{"state": observedOf(session.State)}
		if session.LoginURL != "" {
			payload["loginUrl"] = session.LoginURL
		}
		if program := programPayload(session.Program); program != nil {
			payload["program"] = program
		}
		h.reporter.Append(session.ID, "agent.observed", payload)
	}
}

// FirstPrompt is the session service's publisher for the first message
// of a session launched with no task, read off the agent's transcript, which
// the control plane names the session from. The reporter keeps
// the event until the control plane acks it, so a link that is down only
// delays it, and reported is called on that ack.
func (h *linkHandler) FirstPrompt(session sessionsdomain.Session, text string, reported func()) bool {
	if h.reporter == nil {
		return false
	}
	h.reporter.AppendSettled(session.ID, "prompt.first", map[string]any{"text": text}, reported)
	return true
}

// DecisionChanged is the session service's publisher for what an agent waits
// on the person for: `agent.decision` with the decision,
// or null once it cleared. A question too large for an event's payload is cut
// down (descriptions first) until it fits; one that never does is reported as
// none rather than as an event the control plane would refuse.
func (h *linkHandler) DecisionChanged(session sessionsdomain.Session, decision *sessionsdomain.Decision) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(session.ID, sessionsdomain.AgentDecisionKind, sessionsdomain.AgentDecisionPayload{Decision: fitDecision(decision)})
}

// Notified is the session service's notifier: `agent.notified` with the
// line an agent sent the person, which the control plane keeps on the
// session for the Inbox.
func (h *linkHandler) Notified(sessionID string, notice sessionsdomain.Notice) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.AgentNotifiedKind, notice)
}

// UsageReported is the session service's usage reporter: `usage.reported`
// with running totals of the session's tokens, tool calls and plan limits.
// The reporter keeps the event until the control plane acks it, and
// reported is called on that ack.
func (h *linkHandler) UsageReported(sessionID string, payload sessionsdomain.UsageReportedPayload, reported func()) {
	if h.reporter == nil {
		return
	}
	h.reporter.AppendSettled(sessionID, sessionsdomain.UsageReportedKind, payload, reported)
}

// PullWatched is the session service's pull watcher: `pull.watched` with the
// pull request a session's agent wants to be woken by, or no longer does.
func (h *linkHandler) PullWatched(sessionID string, watch sessionsdomain.PullWatch) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.PullWatchedKind, watch)
}

// WakeRequested is the session service's waker: `wake.requested` with when
// to wake the session's agent and what to tell it then.
func (h *linkHandler) WakeRequested(sessionID string, wake sessionsdomain.WakeRequest) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.WakeRequestedKind, wake)
}

// TerminalMatched is the session service's publisher for a terminal watch's
// report: `terminal.matched` with the watch and how many lines it has counted.
// The matched text is never in it, nor in the log: it does not leave the host.
func (h *linkHandler) TerminalMatched(sessionID, watchID string, count int) {
	if h.reporter == nil {
		return
	}
	h.reporter.Append(sessionID, sessionsdomain.TerminalMatchedKind, map[string]any{"watchId": watchID, "count": count})
}

// fitDecision is decision cut until its payload fits an event, or nil.
func fitDecision(decision *sessionsdomain.Decision) *sessionsdomain.Decision {
	if decision == nil {
		return nil
	}
	fitted := *decision
	for {
		body, err := json.Marshal(sessionsdomain.AgentDecisionPayload{Decision: &fitted})
		if err == nil && len(body) <= link.MaxEventPayloadBytes {
			return &fitted
		}
		var cut bool
		if fitted, cut = fitted.Shrink(); !cut {
			return nil
		}
	}
}

// programPayload is the agent's own word (OSC 7501) as `agent.observed`
// carries it beside the state: the word itself, which keeps an `error` the
// state folds into `done`, why it is blocked, how far along it is and what
// it says. Nil when the state came from the screen.
func programPayload(p *sessionsdomain.ProgramStatus) map[string]any {
	if p == nil {
		return nil
	}
	out := map[string]any{"state": p.State}
	if p.Kind != "" {
		out["kind"] = p.Kind
	}
	if p.Progress != nil {
		out["progress"] = *p.Progress
	}
	if p.Message != "" {
		out["message"] = p.Message
	}
	if p.Title != "" {
		out["title"] = p.Title
	}
	return out
}

// observedOf maps the runner's states onto the five the log's
// `agent.observed` takes; `starting` reads as `unknown`.
func observedOf(state sessionsdomain.State) string {
	switch state {
	case sessionsdomain.StateWorking, sessionsdomain.StateBlocked, sessionsdomain.StateIdle, sessionsdomain.StateDone:
		return string(state)
	default:
		return "unknown"
	}
}
