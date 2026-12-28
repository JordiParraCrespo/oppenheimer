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
	// read is every message counted, and whether it was settled.
	read map[string]bool
	// open is the newest message still being written, "" for none: OpenCode
	// writes one reply at a time, so an older one is not going to change.
	open string
	// rest is the cursor of the pages a read did not get to, "" for none.
	rest    string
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
		seen = &measured{counter: parts.NewCounter(), read: map[string]bool{}}
		m.conversations[conversation.ID] = seen
	}
	if seen.open != "" || seen.rest != "" || seen.updated != conversation.Time.Updated {
		pages := pages{api: api, conversation: conversation.ID, from: max(conversation.Time.Created, since), into: into}
		if seen.catchUp(ctx, pages) != nil {
			return
		}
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

// pages is what a read of one conversation goes by.
type pages struct {
	api          api
	conversation string
	// from is when the conversation's own messages begin: one older than the
	// conversation was copied into it by a fork, and one older than the
	// session is an earlier session's.
	from int64
	into chat.Tally
}

// catchUp counts what is new since the last read, then the pages that one did
// not get to, so a conversation too long for one pass is read over a few.
func (c *measured) catchUp(ctx context.Context, p pages) error {
	var newest []parts.Message
	awaited := c.open
	left, err := c.walk(ctx, p, "", func(page []parts.Message) (last bool) {
		for _, message := range page {
			_, known := c.read[message.Info.ID]
			last = last || known
			if message.Info.ID == awaited {
				awaited = ""
			}
		}
		if newest == nil {
			newest = page
		}
		return last && awaited == ""
	})
	if err != nil && left == "" {
		return err
	}
	c.open = ""
	for _, message := range newest {
		if !c.read[message.Info.ID] {
			c.open = message.Info.ID
		}
	}
	if left != "" {
		// From here back is also all that an earlier read left.
		c.rest = left
	}
	if err != nil || c.rest == "" {
		return err
	}
	c.rest, err = c.walk(ctx, p, c.rest, func([]parts.Message) bool { return false })
	return err
}

// walk counts the conversation's pages from the cursor back, to the one that
// is the last wanted or to the conversation's start, and answers the cursor
// of the page it failed to read.
func (c *measured) walk(ctx context.Context, p pages, cursor string, last func(page []parts.Message) bool) (left string, err error) {
	for {
		page, older, err := p.api.Page(ctx, p.conversation, measurePage, cursor)
		if err != nil {
			return cursor, err
		}
		done := last(page)
		for _, message := range page {
			c.read[message.Info.ID] = message.Info.Time.Created < p.from || c.counter.Count(message, p.into, p.conversation)
		}
		if done || older == "" {
			return "", nil
		}
		cursor = older
	}
}
