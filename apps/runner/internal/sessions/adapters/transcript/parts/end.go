package parts

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

// readEnd ends a turn whose end the store has no word of. OpenCode stops at a
// permission the person refuses, or a question they dismiss, and leaves the
// reply as one that goes on with its calls' answers; a reply cut off with its
// process is left unfinished. The chat would draw either as work under way,
// and hold every message written after it.
//
// last is the newest message as this check read it. The store may have moved
// since, so once it says the conversation is idle, last must still be the
// newest, as it was: a turn that went on would have written another.
func (f *follower) readEnd(ctx context.Context, last Info) {
	idler, ok := f.api.(Idler)
	key := "end:" + last.ID
	if !ok || !last.open() || f.sent[key] != 0 {
		return
	}
	if idle, err := idler.Idle(ctx, f.session); err != nil || !idle {
		return
	}
	now, err := f.api.Messages(ctx, f.session, 1)
	if err != nil || len(now) == 0 {
		return
	}
	newest := now[len(now)-1].Info
	if newest.ID != last.ID || newest.Time != last.Time || !newest.open() {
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

// open is whether a message is a reply that says its turn goes on: not
// finished, or finished for its calls' answers.
func (i Info) open() bool {
	return i.Role == "assistant" && i.Error == nil && (i.Time.Completed == 0 || i.Finish == ToolCalls)
}
