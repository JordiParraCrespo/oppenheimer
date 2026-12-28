package opencode

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/parts"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// measureTimeout bounds one session's measure, which holds the poll loop and
// a session's close.
const measureTimeout = 5 * time.Second

var _ chat.SessionUsageSource = Conversations{}

// NewSessionMeter implements chat.SessionUsageSource.
func (o Conversations) NewSessionMeter() chat.SessionMeter {
	return &meter{owners: o.owners, mains: map[string]bool{}, conversations: map[string]*parts.Reading{}}
}

// meter measures the conversations one session's OpenCode worked in, and
// those of their subagents, each a source of its own, through the API the
// chat reads.
type meter struct {
	owners *owners
	// mains is every conversation the session's own process was heard in:
	// `/new` leaves one behind that may not have been read to its end.
	mains         map[string]bool
	conversations map[string]*parts.Reading
}

// Measure implements chat.SessionMeter.
func (m *meter) Measure(session domain.Session, into chat.Tally) {
	if session.Launch.Server == nil || !session.State.Live() {
		return
	}
	server := *session.Launch.Server
	ctx, cancel := context.WithTimeout(context.Background(), measureTimeout)
	defer cancel()
	api := newAPI(server)
	for _, id := range m.owners.workedIn(ctx, api, session, len(m.mains) > 0) {
		m.mains[id] = true
	}
	for id := range m.mains {
		if conversation, err := api.Session(ctx, id); err == nil {
			m.measure(ctx, api, conversation, server.Since, into)
		}
	}
}

// measure reads what is new in conversation and in its subagents'. since is
// when the session first launched.
func (m *meter) measure(ctx context.Context, api api, conversation parts.Session, since int64, into chat.Tally) {
	reading := m.conversations[conversation.ID]
	if reading == nil {
		reading = parts.NewReading()
		m.conversations[conversation.ID] = reading
	}
	if reading.CatchUp(ctx, api, conversation, since, into) != nil {
		return
	}
	children, err := api.Children(ctx, conversation.ID)
	if err != nil {
		return
	}
	for _, child := range children {
		m.measure(ctx, api, child, since, into)
	}
}
