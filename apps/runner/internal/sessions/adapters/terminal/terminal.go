// Package terminal is a session's terminals on the link: one PTY per browser
// connection, opened by `session.attach` under the id the control plane
// allocated, pumped one read per frame under that id, paused by the credit
// window, and closed by `session.detach`, by the PTY ending, or by the link
// going away. Its bytes take the link or a direct channel to the browser
// (direct.Path); this package answers the browser's offer for one.
//
// The attachments live in the link's one table (link.Streams), beside the
// port tunnels and the device screens, so the link's epoch decides whether an
// attachment is live. The browser's keystrokes reach an attachment as frames
// under its id: an attachment is a link.FrameSink.
package terminal

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/direct"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// ReadBuffer is the PTY read buffer, 32 KB: one read is one frame.
const ReadBuffer = 32 * 1024

// attachmentInput bounds the keystroke frames one attachment can have waiting
// for its PTY. A PTY that has not taken 64 frames has a wedged client behind
// it, and the attachment is closed rather than let it stall the read loop —
// the same policy as a slow WebSocket consumer (packages/go/ws).
const attachmentInput = 64

// Options is what the handler opens terminals through.
type Options struct {
	Sessions      Sessions
	Conversations Conversations
	// Answerer answers browsers' offers for a direct path; nil is a host
	// that offers none, and its hello does not name the capability.
	Answerer *direct.Answerer
	// Interacted is told, throttled, that a person typed into a session's
	// terminal; nil reports nothing.
	Interacted func(sessionID string)
	Logger     *slog.Logger
}

// Sessions is the session service as this route reaches it: on a machine of
// several accounts, the link's own account's view (app.AccountSessions).
type Sessions interface {
	WindowOpen(ctx context.Context, id string, window int) bool
	Attach(ctx context.Context, id string, window int, size app.Size, readOnly bool) (app.Attachment, error)
	Scrollback(ctx context.Context, id string, window, lines int) (string, error)
	Send(ctx context.Context, id string, window int, keys string) error
}

// Conversations is the chat a terminal attachment follows.
type Conversations interface {
	FollowChat(ctx context.Context, id string, entryMax, batchMax, commandsMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error
}

var (
	_ Sessions      = (*app.Service)(nil)
	_ Sessions      = (*app.AccountSessions)(nil)
	_ Conversations = (*app.Conversations)(nil)
	_ Conversations = app.AccountConversations{}
)

// Handler routes the terminal messages to the session service.
type Handler struct {
	opts   Options
	port   link.Port
	logger *slog.Logger

	mu sync.Mutex
	// interacted is the last time a keystroke was reported for each session,
	// throttling Interacted across every attachment on it, relay and direct.
	interacted map[string]time.Time
	// typed is how much of each browser's typing reached its pane.
	typed typedStreams
}

var _ link.Route = (*Handler)(nil)

func New(opts Options, port link.Port) *Handler {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Handler{opts: opts, port: port, logger: logger}
}

// Capabilities names what an attachment can carry beside its bytes (the
// chat, its older turns and its images, the scrollback), and the direct path,
// with its proof, when the host can answer: the relay invites only a runner naming
// both, since the console refuses an unproved channel.
func (h *Handler) Capabilities() []string {
	named := []string{link.CapabilityAttachmentChat, link.CapabilityAttachmentChatOlder, link.CapabilityAttachmentChatImage, link.CapabilityAttachmentHistory, link.CapabilityAttachmentInputReceived}
	if h.opts.Answerer == nil {
		return named
	}
	return append(named, link.CapabilityAttachmentDirect, link.CapabilityAttachmentDirectProof)
}

func (h *Handler) LinkUp() {}

// Takes is the attachments' messages. None waits on the link's read loop:
// opening a PTY and answering an offer go off it, a session's commands to its
// lane.
func (h *Handler) Takes() []link.Take {
	return []link.Take{
		link.On(func(m link.SessionAttach) {
			// An attachment id belongs to the link that allocated it; one
			// queued past that link's end is dropped, and the browser
			// reattaches through the next. attach checks again once its PTY
			// is open, since the link can drop while tmux attaches.
			// Off the lane: an attach waits on the session's pane, not on the
			// create that is making it. Queued, it would sit behind the clone
			// and the agent launch for work it does not need — which is the
			// whole of what building the terminal first was meant to avoid.
			streams := h.port.Streams()
			epoch := streams.Epoch()
			arrival := h.typed.arrive()
			h.port.Go(m, func() {
				if streams.Live(epoch) {
					h.attach(h.port.Life(), m, epoch, arrival)
				}
			})
		}),
		link.On(func(m link.SessionInput) {
			h.port.Run(m.SessionID, m, func() { h.input(h.port.Life(), m) })
		}),
		link.On(func(m link.SessionResize) {
			// An ioctl on an open PTY, done here like a credit, so a resize
			// never waits behind a file paste in the session's lane. One
			// for an attachment still being opened is kept for it: the attach
			// runs off the lane, so there is no queue to hold its place.
			if !h.resize(m) {
				h.holdResize(m)
			}
		}),
		link.On(func(m link.SessionDetach) {
			h.port.Run(m.SessionID, m, func() { h.detach(m.AttachmentID) })
		}),
		link.On(func(m link.AttachmentDirectOffer) {
			// Gathering candidates takes up to seconds, and the attachment
			// may still be opening: never on the read loop.
			epoch := h.port.Streams().Epoch()
			h.port.Go(m, func() { h.directOffer(m, epoch) })
		}),
		link.On(func(m link.AttachmentPath) {
			h.directInputOffset(m)
		}),
		link.On(func(m link.AttachmentChatOlder) {
			// The reader scrolled to the top of the chat: its follower reads
			// the page, never the read loop.
			if att := h.attachmentByID(m.AttachmentID); att != nil && att.chatOlder != nil {
				select {
				case att.chatOlder <- m.Before:
				default:
				}
			}
		}),
		link.On(func(m link.AttachmentChatImage) {
			// The chat draws an image: its follower reads it, never the read
			// loop.
			if att := h.attachmentByID(m.AttachmentID); att != nil && att.chatImages != nil {
				select {
				case att.chatImages <- app.ChatImageRef{At: m.At, Index: m.Index, AgentID: m.AgentID}:
				default:
				}
			}
		}),
		link.On(func(m link.AttachmentHistory) {
			// A watcher scrolled back: its history reader asks tmux, never
			// the read loop.
			if att := h.attachmentByID(m.AttachmentID); att != nil {
				select {
				case att.history <- m.Lines:
				default:
				}
			}
		}),
	}
}

type attachment struct {
	h         *Handler
	id        uint32
	sessionID string
	window    int
	pty       app.Attachment
	cancel    context.CancelFunc
	flow      *link.FlowWindow
	// epoch is the link that allocated the id, for the log.
	epoch uint64
	// input is the keystrokes waiting for the PTY. inputPump writes them, so
	// a PTY that stops taking them never blocks the read loop.
	input chan []byte
	// readOnly is a watcher's attachment: its keystrokes are dropped here,
	// whatever reached the link, as well as by tmux and by the relay.
	readOnly bool
	// path is where its bytes go: the link, or a direct channel.
	path direct.Path
	// chatOlder is the offset the console asked for the chat's older turns
	// before, for the attachment's chat follower; one at a time, a second
	// dropped while one waits. Nil unless the attach said chatTail: the
	// chat is then sent whole, and an ask has nowhere to go.
	chatOlder chan int64
	// chatImages is the images the console asked for, for the same follower;
	// it asks for fewer at a time than wait here (chatImagesWaiting), and one
	// more is dropped. Nil unless the attach said chatImages: the entries
	// then carry their previews.
	chatImages chan app.ChatImageRef
	// history is how many lines of scrollback the console asked for, for
	// the attachment's history reader (`attachment.history`); one at a
	// time, a second dropped while one is read.
	history chan int
	// typed counts what this attachment types, for a browser that asked
	// (`inputStream`); nil for one that did not.
	typed *typing
	// closing ends the PTY once.
	closing sync.Once
}

var _ link.FrameSink = (*attachment)(nil)

// Credit is the browser's acknowledgement of bytes it consumed.
func (att *attachment) Credit(bytes int) { att.flow.Credit(bytes) }

// Stop ends the attachment; the relay already knows.
func (att *attachment) Stop() { att.stop() }

// Frame is a browser's keystrokes for the attachment. It runs on the read
// loop, so it only queues them: the attachment's inputPump writes them to the
// PTY, whose write blocks once the client behind it stops reading.
func (att *attachment) Frame(bytes []byte) {
	if att.readOnly {
		return
	}
	// The frame may be a view into the read buffer, which is not ours to keep.
	att.path.LinkInput(append([]byte(nil), bytes...), att.h.inputQueue(att))
}

// stop ends an attachment's PTY, its reads and its direct path. The caller
// has already taken it out of the table (or is replacing the table).
//
// It never waits: a counted attachment whose last keys may still be on their
// way into the pane has its PTY closed a moment later.
func (att *attachment) stop() {
	att.flow.Close()
	att.cancel()
	att.path.Close()
	if att.typed == nil {
		_ = att.pty.Close()
		return
	}
	att.closing.Do(func() {
		crash.Go("closing a terminal", func() {
			defer close(att.typed.ended)
			att.typed.settle()
			_ = att.pty.Close()
		})
	})
}

// Attachment ids are printed in logs as hex, for a person matching them to
// the control plane's; nothing parses them back.
func (att *attachment) String() string { return fmt.Sprintf("attachment#%08x", att.id) }

// queueInput hands a keystroke frame to the attachment's inputPump, and
// reports whether it took it. It never blocks: the read loop and the direct
// channel both call it.
func (h *Handler) queueInput(att *attachment, frame []byte) bool {
	select {
	case att.input <- frame:
		return true
	default:
		// The PTY has not drained a full queue: the client behind it is
		// wedged. Close this attachment rather than stall every other one on
		// the link; the browser reattaches.
		if h.release(att) {
			h.logger.Warn("attachment input stalled; closing it",
				slog.String("attachment", att.String()), slog.Uint64("epoch", att.epoch))
			crash.Go("closing a terminal", func() { h.closeAttachment(att, "input stalled") })
		}
		return false
	}
}

// Size is a terminal's size as a browser asked for it, held to what a PTY
// takes.
func Size(cols, rows int) app.Size {
	return app.Size{Cols: clamp(cols), Rows: clamp(rows)}
}

func clamp(v int) uint16 {
	switch {
	case v < 1:
		return 1
	case v > 10_000:
		return 10_000
	}
	return uint16(v)
}
