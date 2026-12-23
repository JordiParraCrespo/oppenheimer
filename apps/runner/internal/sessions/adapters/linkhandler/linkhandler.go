// Package linkhandler is the session commands on the link that read or ask
// and answer once: a page of a session's conversation (`transcript.read`),
// what its checkouts changed (`session.changes.read`), a reply sent to a
// Claude Code cloud session (`cloud.reply`), and a bot typing into a blank
// terminal and reading its screen back (`terminal.drive`).
package linkhandler

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Lanes. Each read runs off the read loop.
const (
	// laneTranscriptRead reads pages of conversations one at a time: each is
	// a read of up to a few megabytes of one file.
	laneTranscriptRead = "transcript:read"
	// laneChangesRead reads sessions' changes one at a time: each runs git
	// over a checkout and may fetch blobs as it reads.
	laneChangesRead = "changes:read"
	// laneCloudReply prefixes one lane per cloud session, so two replies
	// reach it in the order they came.
	laneCloudReply = "cloud:reply:"
)

// CloudReplier sends the person's message to a Claude Code cloud session,
// which wakes it when it is idle.
type CloudReplier interface {
	Send(ctx context.Context, cloudSessionID, text string) error
}

// Options is what the handler reads sessions through.
type Options struct {
	Sessions      Sessions
	Conversations Conversations
	Replier       CloudReplier
	// Drivable is the host's exec policy on `terminal.drive`: nil when it
	// lets a bot drive a terminal, the refusal otherwise. A nil Drivable
	// refuses every drive.
	Drivable func() error
}

// Sessions is the session service as these reads reach it: on a machine of
// several accounts, the link's own account's view (app.AccountSessions).
type Sessions interface {
	ReadChanges(ctx context.Context, id string, uncommitted bool, bounds domain.ChangesBounds) ([]domain.CheckoutChanges, error)
	Drive(ctx context.Context, id string, req app.DriveRequest) (app.DriveResult, error)
	// UsageLinkUp has the sessions' usage totals sent whole again.
	UsageLinkUp()
}

// Conversations is the transcript a `transcript.read` pages through.
type Conversations interface {
	ReadTranscript(id string, req app.TranscriptPageRequest) (app.TranscriptPage, error)
}

var (
	_ Sessions      = (*app.Service)(nil)
	_ Sessions      = (*app.AccountSessions)(nil)
	_ Conversations = (*app.Conversations)(nil)
	_ Conversations = app.AccountConversations{}
)

// Handler routes the session reads to the session service.
type Handler struct {
	opts Options
	port link.Port
	// drives answers a retried `terminal.drive` with the screen it already
	// left, instead of typing its text a second time.
	drives link.Replays[link.TerminalScreen]
}

var _ link.Route = (*Handler)(nil)

func New(opts Options, port link.Port) *Handler {
	return &Handler{opts: opts, port: port}
}

func (h *Handler) Types() []string {
	return []string{link.TypeTranscriptRead, link.TypeSessionChangesRead, link.TypeCloudReply, link.TypeTerminalDrive}
}

// Capabilities is empty: these are named in the hello's fixed list, which
// every runner sends.
func (h *Handler) Capabilities() []string { return nil }

func (h *Handler) LinkUp() { h.opts.Sessions.UsageLinkUp() }

func (h *Handler) Handle(msg link.Message) {
	switch msg.Type {
	case link.TypeTranscriptRead:
		var m link.TranscriptRead
		if msg.Decode(&m) == nil {
			h.port.Run(laneTranscriptRead, func() { h.transcriptRead(m) })
		}
	case link.TypeSessionChangesRead:
		var m link.SessionChangesRead
		if msg.Decode(&m) == nil {
			// The read's time starts now, not when it leaves the lane: the
			// control plane's wait does, and reads queue behind each other.
			arrived := time.Now()
			h.port.Run(laneChangesRead, func() { h.ChangesRead(h.port.Life(), arrived, m) })
		}
	case link.TypeCloudReply:
		var m link.CloudReply
		if msg.Decode(&m) == nil {
			// A round trip to claude.ai, and its budget starts on arrival.
			received := time.Now()
			h.port.Run(laneCloudReply+m.CloudSessionID, func() { h.CloudReply(h.port.Life(), m, received) })
		}
	case link.TypeTerminalDrive:
		var m link.TerminalDrive
		if msg.Decode(&m) == nil {
			// One lane per session, so two drives of one terminal type in
			// the order they were sent and never into each other.
			h.port.Run(laneTerminal+m.SessionID, func() { h.driveTerminal(h.port.Life(), m) })
		}
	}
}
