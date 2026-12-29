package parts

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// readEnd ends a turn whose end the store has no word of. OpenCode stops at a
// permission the person refuses, or a question they dismiss, and leaves the
// reply as one that goes on with its calls' answers; a message that waited
// behind that turn is left with no reply, and a reply cut off with its process
// unfinished. The chat would draw each as work under way, and hold every
// message written after it.
//
// message is the newest one as this check read it. The store may have moved
// since, so once it says the conversation is idle, it must still be the
// newest, as it was: a turn that went on would have written another.
func (f *follower) readEnd(ctx context.Context, message Message) {
	idler, ok := f.api.(Idler)
	last := message.Info
	if !ok || !message.open() || f.sent["end:"+last.ID] != 0 {
		return
	}
	if idle, err := idler.Idle(ctx, f.session); err != nil || !idle {
		f.idle = idleSeen{}
		return
	}
	if last.Time.Completed == 0 {
		// A message is there a moment before its turn is, and a reply that
		// failed is unfinished a moment after its turn, until its error is.
		if f.idle.message != last.ID {
			f.idle = idleSeen{message: last.ID, at: time.Now()}
			return
		}
		if time.Since(f.idle.at) < unansweredFor {
			return
		}
	}
	now, err := f.api.Messages(ctx, f.session, 1)
	if err != nil || len(now) == 0 {
		return
	}
	newest := now[len(now)-1]
	if newest.Info.ID != last.ID || newest.Info.Time != last.Time || !newest.open() {
		return
	}
	f.interrupted(last)
}

// interrupted ends the turn on a message, once.
func (f *follower) interrupted(last Info) {
	key := "end:" + last.ID
	if f.sent[key] != 0 {
		return
	}
	f.sent[key] = sentAll
	at := last.Time.Completed
	if at == 0 {
		at = time.Now().UnixMilli()
	}
	f.add(chat.Entry{
		Type: "user", UUID: key, Timestamp: stamp(at),
		Message: chat.Message{Role: "user", Content: chat.Interrupted},
	})
}

// unansweredFor is how long a conversation is idle on a message before it is
// one no turn will answer.
const unansweredFor = time.Second

// idleSeen is the message a conversation was first seen idle on, and when.
type idleSeen struct {
	message string
	at      time.Time
}

// open is whether a turn goes on after this message, by what it says: one of
// the person's, or a reply not finished, or finished for its calls' answers.
func (m Message) open() bool {
	i := m.Info
	if i.Role == "user" {
		return true
	}
	return i.Role == "assistant" && i.Error == nil &&
		(i.Time.Completed == 0 || i.Finish == ToolCalls || m.cut())
}

// cut is whether this is a reply finished with nothing in it and no word of
// why: what OpenCode (1.19.6) leaves of a turn stopped while it waits to try a
// request again.
func (m Message) cut() bool {
	i := m.Info
	return i.Role == "assistant" && i.Error == nil && i.Time.Completed != 0 && i.Finish == "" && len(m.Parts) == 0
}
