package terminal

import (
	"errors"
	"io"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

const (
	// typedKept is how long the count of a stream nobody is attached with is
	// kept. A browser holds what it typed for far less, so a count older than
	// this has nobody left to ask for it.
	typedKept = 10 * time.Minute
	// typedDrain is how long a PTY is left alone after its last write before it
	// is closed. A write returns once the kernel has the keys, and closing the
	// PTY throws away the ones tmux has not read, which takes it milliseconds.
	typedDrain = 100 * time.Millisecond
	// typedSettle bounds the wait for a write under way. One that takes longer
	// is stuck, and closing the PTY does not end it.
	typedSettle = time.Second
)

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

// typedStream is the attachment one browser terminal types through now, and
// when its attach arrived. One at a time does.
type typedStream struct {
	owner   *attachment
	arrival uint64
}

// typing is one attachment's keystrokes, counted. Nothing waits for its lock
// longer than an addition: a write can be stuck for good.
type typing struct {
	mu sync.Mutex
	// before is what the stream's earlier attachments typed; ready is closed
	// once it is known.
	before int64
	// known says that the browser was told a count it can go by.
	known bool
	ready chan struct{}
	bytes int64
	// writing and at are the write under way and when the last one ended.
	writing bool
	at      time.Time
	// sealed takes no more keys. lost says that some of the keys may not have
	// reached the pane, so the count says nothing.
	sealed, lost bool
	// ended is closed once its PTY is.
	ended chan struct{}
}

func newTyping() *typing {
	return &typing{ready: make(chan struct{}), ended: make(chan struct{}), at: time.Now().Add(-typedDrain)}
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

// claim makes att the one attachment typing under key. It answers the one that
// was, if any, for the caller to end; or false when a later attach has it.
func (t *typedStreams) claim(key typedKey, att *attachment, arrival uint64) (previous *attachment, ok bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.forget(time.Now())
	stream := t.streams[key]
	if stream == nil {
		stream = &typedStream{}
		if t.streams == nil {
			t.streams = map[typedKey]*typedStream{}
		}
		t.streams[key] = stream
	} else if stream.arrival > arrival {
		return nil, false
	}
	previous = stream.owner
	stream.owner, stream.arrival = att, arrival
	return previous, true
}

// forget drops the counts nobody can ask for any more. Called with mu held.
func (t *typedStreams) forget(now time.Time) {
	for key, stream := range t.streams {
		if stream.owner.typed.idle(now) > typedKept {
			delete(t.streams, key)
		}
	}
}

// idle is how long ago the typing ended, and zero while it has not.
func (t *typing) idle(now time.Time) time.Duration {
	select {
	case <-t.ended:
	default:
		return 0
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return now.Sub(t.at)
}

var errSealed = errors.New("this terminal takes no more keys")

// write types a frame into pty and counts what it took. A nil typing, of a
// browser that asked for no count, only types.
func (t *typing) write(pty io.Writer, frame []byte) (int, error) {
	if t == nil {
		return pty.Write(frame)
	}
	t.mu.Lock()
	if t.sealed {
		t.mu.Unlock()
		return 0, errSealed
	}
	t.writing = true
	t.mu.Unlock()

	n, err := pty.Write(frame)

	t.mu.Lock()
	defer t.mu.Unlock()
	t.writing, t.at = false, time.Now()
	t.bytes += int64(max(n, 0))
	if err != nil {
		t.lost = true
	}
	return n, err
}

// unread says that the PTY's client ended on its own: the kernel went on
// taking keys nobody was left to read, so what was typed says nothing.
func (t *typing) unread() {
	if t == nil {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.writing || t.bytes > 0 {
		t.lost = true
	}
	t.sealed = true
}

// settling is how long until what was typed is in the pane, at the soonest.
func (t *typing) settling() time.Duration {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.writing {
		return typedDrain
	}
	return typedDrain - time.Since(t.at)
}

// settle takes no more keys and waits until those it took are in the pane.
func (t *typing) settle() {
	t.mu.Lock()
	t.sealed = true
	t.mu.Unlock()
	deadline := time.Now().Add(typedSettle)
	for wait := t.settling(); wait > 0; wait = t.settling() {
		if time.Now().After(deadline) {
			t.mu.Lock()
			t.lost = true
			t.mu.Unlock()
			return
		}
		time.Sleep(min(wait, 10*time.Millisecond))
	}
}

// count waits for the typing to end and answers all the stream typed so far,
// and whether that is known. One that was not known stays so until a key came:
// the browser holds them until it hears the answer, and if the connection
// dropped first it would take this count for the one it asked about.
func (t *typing) count() (bytes int64, known bool) {
	limit := time.NewTimer(2 * typedSettle)
	defer limit.Stop()
	for _, step := range []chan struct{}{t.ready, t.ended} {
		select {
		case <-step:
		case <-limit.C:
			return 0, false
		}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.lost || (!t.known && t.bytes == 0) {
		return 0, false
	}
	return t.before + t.bytes, true
}

// countInput puts att's typing under the browser's stream and tells the
// browser how much of it was typed before. The attachment the browser had is
// closed first: its connection may be gone without anyone having said so, and
// a keystroke still on its way there would be typed after the browser sent it
// again. It answers false, with att closed, when a later attach of the same
// stream is already here.
func (h *Handler) countInput(att *attachment, name string, arrival uint64) bool {
	defer close(att.typed.ready)
	previous, ok := h.typed.claim(typedKey{session: att.sessionID, window: att.window, stream: name}, att, arrival)
	if !ok {
		if h.release(att) {
			h.closeAttachment(att, "the browser attached again")
		}
		return false
	}
	if previous != nil {
		if h.release(previous) {
			h.closeAttachment(previous, "the browser attached again")
		}
		att.typed.before, att.typed.known = previous.typed.count()
	}
	// The wait may outlast the link, and the next one gives the id to another.
	if h.attachmentByID(att.id) != att {
		return false
	}
	_ = h.port.Send(link.AttachmentInputReceived{
		Type: link.TypeAttachmentInputReceived, AttachmentID: att.id, Bytes: att.typed.before, Resumed: att.typed.known,
	})
	return true
}
