package terminal

import (
	"io"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// typedKept is how long the count of a stream nobody is attached with is
// kept. A browser holds what it typed for far less, so a count older than
// this has nobody left to ask for it.
const typedKept = 10 * time.Minute

// typedStreams is how much of each browser's typing reached its pane, by the
// name the browser gives it (`inputStream`). A connection that drops takes
// with it whatever was on its way, and only this side knows how much that
// was: told on its next attach, the browser sends exactly the rest. Kept in
// memory only, so a runner that restarted says it does not know, and nothing
// is typed twice.
//
// The zero typedStreams is empty.
type typedStreams struct {
	mu       sync.Mutex
	arrivals uint64
	streams  map[typedKey]*typedStream
}

// typedKey holds the session and window beside the browser's name, so a name
// reused for another terminal never reads this one's count.
type typedKey struct {
	session string
	window  int
	stream  string
}

// typedStream is one browser terminal's typing, over every attachment it has
// had. One attachment at a time types under it.
type typedStream struct {
	// owner and arrival are the table's, under its lock: the attachment typing
	// now and when its attach arrived.
	owner   *attachment
	arrival uint64

	// mu is held while a frame is written, so a count read after the previous
	// attachment's PTY is closed has everything that PTY took.
	mu    sync.Mutex
	bytes int64
	// at is when it was last claimed or typed under.
	at time.Time
}

// arrive numbers an attach in the order the link delivered it. Opening a PTY
// takes a while and off the read loop, so two attaches of one stream may
// finish the other way round; the later one is the browser's.
func (t *typedStreams) arrive() uint64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.arrivals++
	return t.arrivals
}

// claim makes att the one attachment typing under key. It answers the stream,
// the attachment that was, if any, for the caller to close before it reads
// the count, and whether the stream was known; or nil when a later attach has
// it already.
func (t *typedStreams) claim(key typedKey, att *attachment, arrival uint64) (stream *typedStream, previous *attachment, known bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.forget(time.Now())
	stream, known = t.streams[key]
	if !known {
		stream = &typedStream{}
		if t.streams == nil {
			t.streams = map[typedKey]*typedStream{}
		}
		t.streams[key] = stream
	} else if stream.arrival > arrival {
		return nil, nil, true
	}
	previous = stream.owner
	stream.owner, stream.arrival = att, arrival
	return stream, previous, known
}

// forget drops the counts nobody can ask for any more. Called with mu held.
func (t *typedStreams) forget(now time.Time) {
	for key, stream := range t.streams {
		if stream.owner.ended() && now.Sub(stream.touched()) > typedKept {
			delete(t.streams, key)
		}
	}
}

func (s *typedStream) touched() time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.at
}

// count is how much was typed so far.
func (s *typedStream) count() int64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.at = time.Now()
	return s.bytes
}

// write types a frame into pty and counts what it took. A nil stream, a
// browser that asked for no count, only types.
func (s *typedStream) write(pty io.Writer, frame []byte) (int, error) {
	if s == nil {
		return pty.Write(frame)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	n, err := pty.Write(frame)
	s.bytes += int64(max(n, 0))
	s.at = time.Now()
	return n, err
}

// countInput puts att's typing under the browser's stream and tells the
// browser how much of it was typed before. The attachment the browser had is
// closed first: its connection may be gone without anyone having said so, and
// a keystroke still on its way there would be typed after the browser sent it
// again. It answers false, with att closed, when a later attach of the same
// stream is already here.
func (h *Handler) countInput(att *attachment, name string, arrival uint64) bool {
	stream, previous, known := h.typed.claim(typedKey{session: att.sessionID, window: att.window, stream: name}, att, arrival)
	if stream == nil {
		if h.release(att) {
			h.closeAttachment(att, "the browser attached again")
		}
		return false
	}
	if previous != nil && previous != att && h.release(previous) {
		h.closeAttachment(previous, "the browser attached again")
	}
	att.typed = stream
	_ = h.port.Send(link.AttachmentInputReceived{
		Type: link.TypeAttachmentInputReceived, AttachmentID: att.id, Bytes: stream.count(), Resumed: known,
	})
	return true
}
