package app

import (
	"context"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// usageEvery is how often ReportUsage measures the sessions: a minute's
// delay is nothing on a chart of hours, and each report is an event the
// control plane keeps.
const usageEvery = time.Minute

// usageResendAfter is how long a session's reports may wait for the
// control plane before they are offered again. Until then the reporter
// holds them and resends them itself on a new link; past it, they may have
// been dropped at the reporter's cap, which settles nothing.
const usageResendAfter = 30 * time.Minute

// usageAfterClose is how long a closed session is still measured: its
// agent's last lines may land after the last pass before it closed.
const usageAfterClose = 10 * time.Minute

// usageRecheckEvery is the soonest a new link has the sessions' totals sent
// whole again, so a link that keeps dropping does not send them each time.
const usageRecheckEvery = time.Hour

// measureWait is how long a stop or a close waits for a session's last
// measure.
const measureWait = 5 * time.Second

// usageReports is what ReportUsage keeps between passes.
type usageReports struct {
	mu   sync.Mutex
	last time.Time
	sent map[string]*domain.UsageSent
	// acked, under its own lock, is what the control plane acknowledged
	// since the last pass, applied to sent when the next one starts: the
	// reporter may acknowledge from inside the call that appends, while
	// the pass holds mu.
	ackMu sync.Mutex
	acked []func()
	// relinked, under ackMu too, is whether a link came up since the totals
	// were last sent whole, at recheckedAt.
	relinked    bool
	recheckedAt time.Time
	// waiting is each session's reports the control plane has not settled
	// yet. A session with some is not reported again until they settle or
	// usageResendAfter passes, so an outage queues one copy, not one a pass.
	waiting map[string]*usageWaiting
}

// usageWaiting is one pass's reports for a session, still unsettled.
type usageWaiting struct {
	reports int
	since   time.Time
}

// UsageLinkUp is told of each new link. The control plane behind it may have
// been updated: the one before acknowledged a bucket's newer counting
// without knowing to replace the old one with it, so an acknowledgement
// holds only for the link it came on.
func (s *Service) UsageLinkUp() {
	s.usage.ackMu.Lock()
	defer s.usage.ackMu.Unlock()
	s.usage.relinked = true
}

// ReportUsage is the poll loop's usage pass, at most once every usageEvery:
// for each open session, and each closed within usageAfterClose, the
// buckets of its agent's usage that moved since what the control plane last
// acknowledged, as `usage.reported` events that each fit an event's payload. A report the control plane never
// settles is held by the reporter, which resends it on a new link, and is
// offered again only after usageResendAfter (it may have been dropped past
// the reporter's cap); one sent twice counts once, because each bucket is a
// running total the control plane keeps the greater of.
func (s *Service) ReportUsage() {
	meter, ok := s.transcripts.(UsageReader)
	if !ok {
		return
	}
	now := s.now()
	s.mu.Lock()
	reporter, reports := s.publisher.(UsageReporter)
	var live []domain.Session
	keep := map[string]bool{}
	for id, session := range s.recordsLocked() {
		if session.State != domain.StateClosed || now.Sub(session.Updated) < usageAfterClose {
			live = append(live, session.Clone())
			keep[id] = true
		}
	}
	s.mu.Unlock()
	if !reports {
		return
	}

	s.usage.mu.Lock()
	defer s.usage.mu.Unlock()
	if now.Sub(s.usage.last) < usageEvery {
		return
	}
	s.usage.last = now
	s.usage.ackMu.Lock()
	acked := s.usage.acked
	s.usage.acked = nil
	recheck := s.usage.relinked && now.Sub(s.usage.recheckedAt) >= usageRecheckEvery
	if recheck {
		s.usage.relinked, s.usage.recheckedAt = false, now
	}
	s.usage.ackMu.Unlock()
	for _, ack := range acked {
		ack()
	}
	if s.usage.sent == nil || recheck {
		s.usage.sent = map[string]*domain.UsageSent{}
	}
	if s.usage.waiting == nil {
		s.usage.waiting = map[string]*usageWaiting{}
	}
	for id := range s.usage.sent {
		if !keep[id] {
			delete(s.usage.sent, id)
		}
	}
	for id, waiting := range s.usage.waiting {
		if !keep[id] || waiting.reports <= 0 {
			delete(s.usage.waiting, id)
		}
	}
	meter.PruneUsage(keep)
	pruned := map[UsageReader]bool{meter: true}
	for _, session := range live {
		meter, ok := s.meterOf(session)
		if !ok {
			continue
		}
		if !pruned[meter] {
			meter.PruneUsage(keep)
			pruned[meter] = true
		}
		if waiting := s.usage.waiting[session.ID]; waiting != nil && now.Sub(waiting.since) < usageResendAfter {
			continue
		}
		sent := s.usage.sent[session.ID]
		if sent == nil {
			sent = domain.NewUsageSent()
			s.usage.sent[session.ID] = sent
		}
		changed := sent.Changed(meter.Usage(session))
		if changed.Empty() {
			continue
		}
		payloads := domain.UsageReports(changed)
		waiting := &usageWaiting{reports: len(payloads), since: now}
		s.usage.waiting[session.ID] = waiting
		for _, payload := range payloads {
			reporter.UsageReported(session.ID, payload, func() {
				s.usage.ackMu.Lock()
				defer s.usage.ackMu.Unlock()
				s.usage.acked = append(s.usage.acked, func() {
					sent.Sent(payload)
					waiting.reports--
				})
			})
		}
	}
}

// measureServed measures a session whose agent serves its conversation
// (OpenCode) just before its terminal is ended: unlike a file, it cannot be
// read once the agent is gone, and the next pass reports what was measured.
// An agent that does not answer, or a pass waiting on one, holds the end for
// measureWait at most.
func (s *Service) measureServed(ctx context.Context, session domain.Session) {
	if !session.Agent.ServesConversation() || !session.State.Live() {
		return
	}
	meter, ok := s.meterOf(session)
	if !ok {
		return
	}
	measured := make(chan struct{})
	crash.Go("measuring a session before it ends", func() {
		defer close(measured)
		s.usage.mu.Lock()
		defer s.usage.mu.Unlock()
		meter.Usage(session)
	})
	select {
	case <-measured:
	case <-ctx.Done():
	case <-time.After(measureWait):
	}
}
