package app

import (
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// usageEvery is how often ReportUsage measures the sessions: a minute's
// delay is nothing on a chart of hours, and each report is an event the
// control plane keeps.
const usageEvery = time.Minute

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
}

// ReportUsage is the poll loop's usage pass, at most once every usageEvery:
// for each session that is not closed, the buckets of its agent's usage that
// moved since what the control plane last acknowledged, as `usage.reported`
// events that each fit an event's payload. A report the control plane never
// acknowledges (lost with the link, dropped past the reporter's cap) is
// offered again on the next pass; one sent twice counts once, because each
// bucket is a running total the control plane keeps the greater of.
func (s *Service) ReportUsage() {
	meter, ok := s.transcripts.(UsageReader)
	if !ok {
		return
	}
	s.mu.Lock()
	reporter, reports := s.publisher.(UsageReporter)
	var live []domain.Session
	keep := map[string]bool{}
	for id, session := range s.sessions {
		if session.State != domain.StateClosed {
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
	now := s.now()
	if now.Sub(s.usage.last) < usageEvery {
		return
	}
	s.usage.last = now
	s.usage.ackMu.Lock()
	acked := s.usage.acked
	s.usage.acked = nil
	s.usage.ackMu.Unlock()
	for _, ack := range acked {
		ack()
	}
	if s.usage.sent == nil {
		s.usage.sent = map[string]*domain.UsageSent{}
	}
	for id := range s.usage.sent {
		if !keep[id] {
			delete(s.usage.sent, id)
		}
	}
	meter.PruneUsage(keep)
	for _, session := range live {
		sent := s.usage.sent[session.ID]
		if sent == nil {
			sent = domain.NewUsageSent()
			s.usage.sent[session.ID] = sent
		}
		changed := sent.Changed(meter.Usage(session))
		if changed.Empty() {
			continue
		}
		for _, payload := range domain.UsageReports(changed) {
			reporter.UsageReported(session.ID, payload, func() {
				s.usage.ackMu.Lock()
				defer s.usage.ackMu.Unlock()
				s.usage.acked = append(s.usage.acked, func() { sent.Sent(payload) })
			})
		}
	}
}
