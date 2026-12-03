package cli

// The attachments of the link: one PTY per browser connection, opened by
// `session.attach` under the id the control plane allocated, pumped one read
// per frame under that id, paused by the credit window, and closed by
// `session.detach`, by the PTY ending, or by the link going away.

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// attach opens a PTY for the id epoch's link allocated. Opening it runs tmux
// and takes a while, so the link may be gone by the time it is open: an id
// belongs to the link that allocated it — the next may give it to another
// browser — so a PTY opened for a link that is gone is closed, not streamed.
func (h *linkHandler) attach(ctx context.Context, m link.SessionAttach, epoch uint64) {
	readOnly := m.ReadOnly
	pty, err := h.app.Sessions.Attach(ctx, m.SessionID, m.Window, sessionsapp.Size{Cols: clampSize(m.Cols), Rows: clampSize(m.Rows)}, readOnly)
	if err != nil {
		h.fail(m.CommandID, err)
		return
	}
	readCtx, cancel := context.WithCancel(context.Background())
	att := &attachment{
		id: m.AttachmentID, sessionID: m.SessionID, window: m.Window, pty: pty, cancel: cancel,
		flow: link.NewFlowWindow(), epoch: epoch, input: make(chan []byte, attachmentInput), readOnly: readOnly,
		history: make(chan int, 1),
	}
	if m.ChatTail {
		// The console can ask for older turns, so the chat goes tail first.
		att.chatOlder = make(chan int64, 1)
	}
	previous, held, ok := h.streams.Add(m.AttachmentID, epoch, att)
	if !ok {
		cancel()
		_ = pty.Close()
		return
	}
	// The viewport the browser sent while this attachment was still opening.
	if early, hadEarly := held.(link.SessionResize); hadEarly {
		_ = pty.Resize(sessionsapp.Size{Cols: clampSize(early.Cols), Rows: clampSize(early.Rows)})
	}
	if previous != nil {
		previous.Stop()
	}
	go h.pump(readCtx, att)
	go h.inputPump(readCtx, att)
	go h.chat(readCtx, att)
	go h.history(readCtx, att)
}

// historyWait bounds one scrollback read: tmux answers in milliseconds, and
// a stuck one must not hold the next ask.
const historyWait = 10 * time.Second

// historyPace is the least time between two scrollback reads of one
// attachment. A page is up to a frame, sent ahead of every PTY frame on the
// link, so a guest asking in a loop would otherwise starve the owner's own
// terminals; the console asks once per scroll back.
const historyPace = time.Second

// history answers the attachment's `attachment.history` asks while it is
// open, one at a time and at most one a `historyPace`, each with one
// `attachment.history.page`. A read or a send that fails answers with a
// `failed` page, so the console says so rather than show nothing to scroll.
func (h *linkHandler) history(ctx context.Context, att *attachment) {
	for {
		select {
		case <-ctx.Done():
			return
		case lines := <-att.history:
			readCtx, cancel := context.WithTimeout(ctx, historyWait)
			text, err := h.app.Sessions.Scrollback(readCtx, att.sessionID, att.window, lines)
			cancel()
			failed := err != nil
			if failed {
				h.logger.Debug("could not read the session's scrollback", slog.String("session", att.sessionID), slog.Any("error", err))
				text = ""
			}
			if ctx.Err() != nil {
				return
			}
			// encoding/json would write each invalid byte as six.
			page, truncated := historyTail(strings.ToValidUTF8(text, ""), link.AttachmentHistoryMaxBytes)
			answer := link.AttachmentHistoryPage{
				Type: link.TypeAttachmentHistoryPage, AttachmentID: att.id, Text: page, Truncated: truncated, Failed: failed,
			}
			if err := h.client.Send(answer); err != nil {
				h.logger.Debug("could not send the session's scrollback", slog.String("session", att.sessionID), slog.Any("error", err))
				answer.Text, answer.Truncated, answer.Failed = "", false, true
				_ = h.client.Send(answer)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(historyPace):
			}
		}
	}
}

// historyTail keeps the newest whole lines of text whose JSON encoding fits
// max bytes, so the page and its envelope fit one frame: a control byte (the
// escape every colour starts with) goes out as six. A page never opens
// mid-line or mid-escape. It reports whether it cut.
func historyTail(text string, max int) (string, bool) {
	size := 0
	start := len(text)
	for start > 0 {
		from := strings.LastIndexByte(text[:start-1], '\n') + 1
		line := jsonSize(text[from:start])
		if size+line > max {
			return text[start:], true
		}
		size += line
		start = from
	}
	return text, false
}

// jsonSize is how many bytes s, valid UTF-8, takes as a JSON string's
// contents, the way encoding/json writes it: control bytes, quotes,
// backslashes, the HTML characters and the line separators escaped.
func jsonSize(s string) int {
	size := 0
	for i := 0; i < len(s); i++ {
		switch c := s[i]; {
		case c == '\n' || c == '\r' || c == '\t' || c == '"' || c == '\\':
			size += 2
		case c < 0x20 || c == '<' || c == '>' || c == '&':
			size += 6
		case c == 0xe2 && i+2 < len(s) && s[i+1] == 0x80 && (s[i+2] == 0xa8 || s[i+2] == 0xa9):
			// U+2028 and U+2029 go out escaped too: three bytes become six.
			size += 6
			i += 2
		default:
			size++
		}
	}
	return size
}

// chat follows the attached session's conversation for the console's chat
// view while the attachment is open, as `attachment.chat`. It rides the
// control queue, so a full one holds the batch for the next check rather
// than dropping it. An agent with no transcript to follow sends nothing.
func (h *linkHandler) chat(ctx context.Context, att *attachment) {
	err := h.app.Conversations.FollowChat(ctx, att.sessionID, link.ChatEntryMaxBytes, link.ChatBatchMaxEntries, link.ChatCommandsMax, att.chatOlder, func(batch sessionsapp.ChatBatch) error {
		return h.client.Send(attachmentChat(att.id, batch))
	})
	if err != nil && !errors.Is(err, sessionsapp.ErrNoChat) {
		h.logger.Debug("could not follow the session's transcript", slog.String("session", att.sessionID), slog.Any("error", err))
	}
}

// attachmentChat is one batch on the wire. Its entries are always a list:
// the follower's first word on a conversation with nothing written yet is a
// reset with no entries, and a nil slice would go as `null`, which the
// control plane refuses, so the console would never learn the chat is there
// and would show the terminal until the agent's first line.
func attachmentChat(id uint32, batch sessionsapp.ChatBatch) link.AttachmentChat {
	entries := batch.Entries
	if entries == nil {
		entries = []string{}
	}
	var commands []link.AttachmentChatCommands
	for _, command := range batch.Commands {
		commands = append(commands, link.AttachmentChatCommands{
			Name: command.Name, Kind: string(command.Kind), Description: command.Description,
		})
	}
	return link.AttachmentChat{
		Type: link.TypeAttachmentChat, AttachmentID: id, Reset: batch.Reset, History: batch.History,
		Before: batch.Before, Older: batch.Older, Entries: entries, Commands: commands,
	}
}

const (
	interactionThrottle = 60 * time.Second
	submitThrottle      = 5 * time.Second
)

// terminalReportPattern matches automatic terminal reports (focus in/out, SGR
// and X10/UTF-8 mouse, DA, DSR/CPR, DECRPM, XTWINOPS, Kitty query, OSC and DCS
// replies) so opening a session, scrolling, or switching tabs never counts as
// human typing.
var terminalReportPattern = regexp.MustCompile(
	`\x1b(?:\[(?:[IO]|<\d+;\d+;\d+[Mm]|M[\s\S]{3}|[?>=][0-9;]*c|\??\d+(?:;\d+)*[Rn]|\??\d+;\d+\$y|[468];\d+;\d+t|\?\d+u)|\][^\x07\x1b]*(?:\x07|\x1b\\)|P[^\x1b]*\x1b\\)`,
)

func classifyTerminalInput(frame []byte) (human, submitted bool) {
	if len(frame) == 0 {
		return false, false
	}
	stripped := terminalReportPattern.ReplaceAll(frame, nil)
	if len(stripped) == 0 {
		return false, false
	}
	return true, bytes.IndexAny(stripped, "\r\n") >= 0
}

// noteInteraction reports throttled human terminal keystrokes as
// `session.interacted` so both direct WebRTC and relay attachments reset the
// backend 30-minute idle clock without amplifying log writes.
func (h *linkHandler) noteInteraction(sessionID string, frame []byte) {
	if h.reporter == nil {
		return
	}
	human, submitted := classifyTerminalInput(frame)
	if !human {
		return
	}
	window := interactionThrottle
	if submitted {
		window = submitThrottle
	}
	now := time.Now()
	h.mu.Lock()
	if h.interacted == nil {
		h.interacted = map[string]time.Time{}
	}
	if prev, ok := h.interacted[sessionID]; ok && now.Sub(prev) < window {
		h.mu.Unlock()
		return
	}
	h.interacted[sessionID] = now
	if len(h.interacted) > 512 {
		for id, at := range h.interacted {
			if now.Sub(at) >= interactionThrottle {
				delete(h.interacted, id)
			}
		}
	}
	h.mu.Unlock()
	h.reporter.Append(sessionID, "session.interacted", map[string]any{"source": "terminal"})
}

// inputPump is the one goroutine writing an attachment's keystrokes to its
// PTY. Closing the PTY — detach, the link going, a stalled queue — unblocks
// a write stuck on it, and the attachment's context ends the loop.
func (h *linkHandler) inputPump(ctx context.Context, att *attachment) {
	for {
		select {
		case <-ctx.Done():
			return
		case frame := <-att.input:
			// A PTY that failed a write has ended; its read pump reports it.
			if n, err := att.pty.Write(frame); err == nil && n > 0 {
				h.noteInteraction(att.sessionID, frame)
			}
		}
	}
}

// pump is the one goroutine reading an attachment's PTY: one read, one frame.
func (h *linkHandler) pump(ctx context.Context, att *attachment) {
	buf := make([]byte, ptyRead)
	for {
		// Flow control: the read waits while the browser's window is spent,
		// so tmux's own buffer, not this process, holds a runaway pane.
		if !att.flow.Acquire(ctx) {
			return
		}
		n, err := att.pty.Read(buf)
		if n > 0 {
			// Reserved before the frame is queued: once queued, the writer may
			// send it and the browser's credit may come back before this line
			// would run, and a credit that finds nothing in flight is lost.
			// A frame that never left gives its reservation back.
			att.flow.Sent(n)
			if sendErr := h.sendOutput(ctx, att, buf[:n]); sendErr != nil {
				att.flow.Credit(n)
				if ctx.Err() != nil {
					return
				}
				break
			}
		}
		if err != nil {
			break
		}
		if ctx.Err() != nil {
			return
		}
	}
	if ctx.Err() != nil {
		return
	}
	// The PTY ended on its own — the window closed, or tmux went — so the id
	// is free and the control plane is told.
	h.streams.Release(att.id, att)
	// Its context ends with it, or inputPump, waiting on it, never returns.
	att.stop()
	_ = h.client.Send(link.AttachmentClosed{Type: "attachment.closed", AttachmentID: att.id, Reason: "pty closed"})
}

// input is the control plane's own path for a window nobody is watching: the
// bytes are typed through tmux. An attached browser's keystrokes never come
// this way — they are binary frames under the attachment id (see Frame).
func (h *linkHandler) input(ctx context.Context, m link.SessionInput) {
	data, err := base64.StdEncoding.DecodeString(m.Data)
	if err != nil || len(data) == 0 {
		return
	}
	if err := h.app.Sessions.Send(ctx, m.SessionID, m.Window, string(data)); err != nil {
		h.fail(m.CommandID, err)
	}
}

// resize sizes an open attachment's PTY, and reports whether there was one.
// holdResize keeps a viewport for an attachment that is still being opened,
// so the attach can apply it as soon as it exists. Only the newest is kept:
// the browser resends on every change, and what the pane needs is the latest.
func (h *linkHandler) holdResize(m link.SessionResize) {
	h.streams.Hold(m.AttachmentID, m)
}

func (h *linkHandler) resize(m link.SessionResize) bool {
	att := h.attachmentByID(m.AttachmentID)
	if att == nil {
		return false
	}
	_ = att.pty.Resize(sessionsapp.Size{Cols: clampSize(m.Cols), Rows: clampSize(m.Rows)})
	return true
}

// release takes att out of the table if it is still there, and reports
// whether it was — so only one caller goes on to close it.
func (h *linkHandler) release(att *attachment) bool {
	return h.streams.Release(att.id, att)
}

// closeAttachment ends an attachment the host gave up on and tells the
// control plane, which frees the id.
func (h *linkHandler) closeAttachment(att *attachment, reason string) {
	att.stop()
	_ = h.client.Send(link.AttachmentClosed{Type: "attachment.closed", AttachmentID: att.id, Reason: reason})
}

func (h *linkHandler) detach(id uint32) {
	if st, ok := h.streams.Take(id, isAttachment); ok {
		st.(*attachment).stop()
	}
}

func (h *linkHandler) attachmentByID(id uint32) *attachment {
	att, _ := h.streams.Get(id).(*attachment)
	return att
}

func isAttachment(st link.Stream) bool { _, ok := st.(*attachment); return ok }

// Attachment ids are printed in logs as hex, for a person matching them to
// the control plane's; nothing parses them back.
func (att *attachment) String() string { return fmt.Sprintf("attachment#%08x", att.id) }
