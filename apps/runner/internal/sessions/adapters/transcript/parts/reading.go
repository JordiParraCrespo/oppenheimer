package parts

import (
	"context"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// readingPage is how many messages a Reading asks for at a time.
const readingPage = 50

// Pages is a store that gives a conversation a page at a time.
type Pages interface {
	// Page is limit of a conversation's messages, oldest first, that come
	// before the cursor, or its last ones with none, and the cursor of the
	// page before them: "" at the conversation's start.
	Page(ctx context.Context, conversation string, limit int, before string) (messages []Message, older string, err error)
}

// Reading is how far one conversation was read and counted. One too long for
// a single pass is read over a few, each going on from where the last stopped.
type Reading struct {
	counter *Counter
	// read is every message counted, and whether it was settled.
	read map[string]bool
	// open is the newest message still being written, "" for none: a reply is
	// written at a time, so an older one is not going to change.
	open string
	// rest is the cursor of the pages a read did not get to, "" for none.
	rest    string
	updated int64
}

// NewReading has read nothing.
func NewReading() *Reading {
	return &Reading{counter: NewCounter(), read: map[string]bool{}}
}

// CatchUp counts what is new in conversation since the last call, then the
// pages that one did not get to; nothing is asked of the store when neither
// can be. A message older than the conversation was copied into it by a fork,
// and one older than since is an earlier session's: neither counts.
func (r *Reading) CatchUp(ctx context.Context, store Pages, conversation Session, since int64, into chat.Tally) error {
	if r.open == "" && r.rest == "" && r.updated == conversation.Time.Updated {
		return nil
	}
	w := walk{
		Reading: r, store: store, conversation: conversation.ID,
		from: max(conversation.Time.Created, since), into: into,
	}
	if err := w.newest(ctx); err != nil {
		return err
	}
	if err := w.left(ctx); err != nil {
		return err
	}
	r.updated = conversation.Time.Updated
	return nil
}

// walk is one CatchUp.
type walk struct {
	*Reading
	store        Pages
	conversation string
	// from is when the messages that count begin.
	from int64
	into chat.Tally
}

// newest counts from the conversation's end back to what was read before,
// the message left open included.
func (w walk) newest(ctx context.Context) error {
	var end []Message
	awaited := w.open
	left, err := w.back(ctx, "", func(page []Message) (last bool) {
		for _, message := range page {
			_, known := w.read[message.Info.ID]
			last = last || known
			if message.Info.ID == awaited {
				awaited = ""
			}
		}
		if end == nil {
			end = page
		}
		return last && awaited == ""
	})
	if err != nil && left == "" {
		return err
	}
	w.open = ""
	for _, message := range end {
		if !w.read[message.Info.ID] {
			w.open = message.Info.ID
		}
	}
	if left != "" {
		// From here back is also all that an earlier read left.
		w.rest = left
	}
	return err
}

// left counts the pages an earlier read did not get to.
func (w walk) left(ctx context.Context) (err error) {
	if w.rest != "" {
		w.rest, err = w.back(ctx, w.rest, func([]Message) bool { return false })
	}
	return err
}

// back counts the conversation's pages from the cursor back, to the one that
// is the last wanted or to the conversation's start, and answers the cursor
// of the page it failed to read.
func (w walk) back(ctx context.Context, cursor string, last func(page []Message) bool) (left string, err error) {
	for {
		page, older, err := w.store.Page(ctx, w.conversation, readingPage, cursor)
		if err != nil {
			return cursor, err
		}
		done := last(page)
		for _, message := range page {
			w.read[message.Info.ID] = message.Info.Time.Created < w.from || w.counter.Count(message, w.into, w.conversation)
		}
		if done || older == "" {
			return "", nil
		}
		cursor = older
	}
}
