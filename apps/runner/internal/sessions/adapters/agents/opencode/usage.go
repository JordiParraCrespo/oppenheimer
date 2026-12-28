package opencode

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/parts"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	// measureTimeout bounds one session's measure, which holds the poll loop
	// and a session's close.
	measureTimeout = 5 * time.Second
	// measurePage is how many messages are read at a time.
	measurePage = 50
)

var _ chat.SessionUsageSource = Conversations{}

// NewSessionMeter implements chat.SessionUsageSource.
func (o Conversations) NewSessionMeter() chat.SessionMeter {
	return &meter{owners: o.owners, mains: map[string]bool{}, conversations: map[string]*measured{}}
}

// meter measures the conversations one session's OpenCode worked in, and
// those of their subagents, each a source of its own, through the API the
// chat reads.
type meter struct {
	owners *owners
	// mains is every conversation the session's own process was heard in:
	// `/new` leaves one behind that may not have been read to its end.
	mains         map[string]bool
	conversations map[string]*measured
}

// measured is how far one conversation was read.
type measured struct {
	counter *parts.Counter
	settled map[string]bool
	// whole is whether it was read back to its start, so that a page holding
	// a settled message has nothing new before it.
	whole bool
	// quiet is whether all that was read last is settled, as of updated.
	quiet   bool
	updated int64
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
	m.find(ctx, api, session)
	for id := range m.mains {
		if conversation, err := api.Session(ctx, id); err == nil {
			m.measure(ctx, api, conversation, server.Since, into)
		}
	}
}

// find adds the conversations the session's process was heard working in. A
// first turn over before anyone listened was not heard: in a worktree of the
// session's own its conversation is the newest there. In a folder of the
// person's that may be another OpenCode's, and what is counted stays counted,
// so there it waits to be heard.
func (m *meter) find(ctx context.Context, api api, session domain.Session) {
	server := *session.Launch.Server
	heard := []string{server.Conversation, m.owners.current(ctx, server)}
	if len(m.mains) == 0 && heard[0] == "" && heard[1] == "" && session.Folder == "" {
		if roots, err := parts.Roots(ctx, api, server.Since, parts.Directory(server.Directory)); err == nil {
			heard = append(heard, parts.Newest(roots, func(s parts.Session) bool { return !m.owners.others(server.Password, s.ID) }))
		}
	}
	for _, id := range heard {
		if id != "" {
			m.mains[id] = true
		}
	}
}

// measure reads what is new in conversation and in its subagents'. since is
// when the session first launched.
func (m *meter) measure(ctx context.Context, api api, conversation parts.Session, since int64, into chat.Tally) {
	seen := m.conversations[conversation.ID]
	if seen == nil {
		seen = &measured{counter: parts.NewCounter(), settled: map[string]bool{}}
		m.conversations[conversation.ID] = seen
	}
	if !seen.whole || !seen.quiet || seen.updated != conversation.Time.Updated {
		// A message older than its conversation was copied into it by a fork,
		// and one older than the session is an earlier session's.
		from := max(conversation.Time.Created, since)
		seen.whole = seen.read(ctx, api, conversation.ID, from, into) == nil
		seen.updated = conversation.Time.Updated
	}
	children, err := api.Children(ctx, conversation.ID)
	if err != nil {
		return
	}
	for _, child := range children {
		m.measure(ctx, api, child, since, into)
	}
}

// read counts the conversation's messages from the newest back to the first
// page already settled, or to its start.
func (c *measured) read(ctx context.Context, api api, id string, from int64, into chat.Tally) error {
	c.quiet = true
	for before := ""; ; {
		messages, older, err := api.Page(ctx, id, measurePage, before)
		if err != nil {
			return err
		}
		known := false
		for _, message := range messages {
			known = known || c.settled[message.Info.ID]
			if message.Info.Time.Created < from {
				continue
			}
			settled := c.counter.Count(message, into, id)
			c.settled[message.Info.ID] = settled
			c.quiet = c.quiet && settled
		}
		if older == "" || (c.whole && known) {
			return nil
		}
		before = older
	}
}
