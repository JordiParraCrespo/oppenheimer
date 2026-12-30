// Package chat is the contract between the shared transcript reader and the
// coding agents: what one agent's conversation reader offers, and the shape
// of the entries it makes. The reader (`sessions/adapters/transcript`) names
// no agent; it asks the one a session runs for the interfaces here and does
// without those it lacks.
//
// An agent offers either a Source, a conversation kept as a file the reader
// follows line by line, or a Follower, which follows a conversation kept
// some other way itself. Everything else is optional, one interface per
// thing an agent can do.
package chat

import (
	"context"
	"encoding/json"
	"os"
	"regexp"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Source is where an agent keeps a session's conversation as a file the
// chat follows, and how the file's lines read as the chat's entries.
type Source interface {
	// Finder is how the session's file is found, asked at each check: its
	// path, or "" while there is none yet. False when this session can have
	// none (a conversation with no name to find it by).
	Finder(session domain.Session) (func() string, bool)
	// Transcriber reads one file, from its start or, for a TurnCutter, from
	// where a turn opens; a new one is made each time the history starts over,
	// and for each turn of an older page.
	Transcriber() Transcriber
}

// Transcriber turns a conversation file's lines into the chat's entries,
// each the JSON of one line of the transcript the console reads (Entry).
type Transcriber interface {
	// Line is the entries one complete line stands for: none, one or several.
	Line(line []byte, max int) [][]byte
	// Quiet is what the transcriber still holds once the file has not grown
	// for since: a reply an agent writes in pieces is whole only when the
	// pieces stop.
	Quiet(since time.Duration, max int) [][]byte
	// Holds is whether it still holds lines read for a later Quiet: the
	// history has not all been sent while it does.
	Holds() bool
}

// LineByLine is the transcriber of a file whose every line is complete and
// stands for at most one entry.
type LineByLine func(line []byte, max int) ([]byte, bool)

// Line implements Transcriber.
func (l LineByLine) Line(raw []byte, max int) [][]byte {
	if entry, ok := l(raw, max); ok {
		return [][]byte{entry}
	}
	return nil
}

// Quiet implements Transcriber.
func (LineByLine) Quiet(time.Duration, int) [][]byte { return nil }

// Holds implements Transcriber.
func (LineByLine) Holds() bool { return false }

// LineEntries is the transcriber of a file whose every line is complete and
// stands for any number of entries.
type LineEntries func(line []byte, max int) [][]byte

// Line implements Transcriber.
func (l LineEntries) Line(raw []byte, max int) [][]byte { return l(raw, max) }

// Quiet implements Transcriber.
func (LineEntries) Quiet(time.Duration, int) [][]byte { return nil }

// Holds implements Transcriber.
func (LineEntries) Holds() bool { return false }

func (LineByLine) readsLinesAlone()  {}
func (LineEntries) readsLinesAlone() {}

// ReadsLinesAlone is whether t says the same of a line whatever came before
// it: a LineByLine or a LineEntries, or one made around them.
func ReadsLinesAlone(t Transcriber) bool {
	_, ok := t.(interface{ readsLinesAlone() })
	return ok
}

// FileReader is a Transcriber that needs to know the file it reads: one
// whose agent keeps what the file leaves out somewhere beside it.
type FileReader interface {
	Reads(path string)
}

// TurnCutter is a Source whose transcript can be cut at a turn's opening:
// a person's message tells where a turn starts, and a new transcriber reads
// from there as one that read the turns before would. A Source with a
// transcriber that carries state from one turn to the next is not, and sends
// its whole history, which no new agent's may (`agents_test.go`,
// sendsWholeHistory).
type TurnCutter interface {
	// OpensTurn is whether a line opens a turn. before is the line before it,
	// nil for none, for an agent that writes a prompt over several lines.
	OpensTurn(line, before []byte) bool
}

// TurnEnder is a TurnCutter's Transcriber that learns how a turn ended from
// the opening of the next one.
type TurnEnder interface {
	// EndTurn is what is left to say of the turn read, once its last line is
	// in. next is the line that opens the turn after it, for how this one
	// ended alone: it is not read.
	EndTurn(next []byte) [][]byte
}

// ImageNamer is a Source whose images can be read again from the line that
// holds them, so its chat can name each one and leave its preview for when a
// reader comes to it.
type ImageNamer interface {
	// NamingTranscriber is Transcriber with each image named (NameImages)
	// instead of previewed.
	NamingTranscriber() Transcriber
	// LineImages is the sources of one line's images, in the order
	// NamingTranscriber numbers them.
	LineImages(line []byte) []json.RawMessage
}

// LinePlacer is a Transcriber that needs to know where each line starts in its
// file: told before each Line.
type LinePlacer interface {
	LineAt(at int64)
}

// PageSource is a Source whose pages are read with their own transcriber,
// not the chat view's. One that reads on from the middle of the file is given
// the line before the page first, and what it makes of it is not on the page.
type PageSource interface {
	PageTranscriber() Transcriber
}

// StatusSource is a Source whose agent hands the runner's status line its
// figures: the conversation whose status goes beside the session's chat.
type StatusSource interface {
	StatusConversation(session domain.Session) string
}

// HeldSource is a Source whose Finder follows the conversation the agent
// reports before the session holds it: its Held file is the one the session
// still names, measured too so a conversation left before any pass read it
// is counted.
type HeldSource interface {
	Held(session domain.Session) string
}

// SubagentSource is a Source whose conversations run subagents that keep
// files of their own.
type SubagentSource interface {
	// Subagents lists the subagents of the conversation kept at main, the
	// path the reader is following.
	Subagents(main string) []Subagent
	// SubagentLine reads one line of a subagent's file for what it says of
	// the subagent: a state, "" for none, and the tokens its context held,
	// 0 for no count.
	SubagentLine(line []byte) (state string, tokens int64)
}

// UsageSource is a Source whose files say what the conversation used.
type UsageSource interface {
	// NewMeter reads one file from its start.
	NewMeter() LineMeter
}

// RecountSource is a UsageSource whose way of counting has changed: a file
// read again may come out lower than it was once reported.
type RecountSource interface {
	// Counting is the way it counts now, raised with each such change: the
	// control plane then replaces a bucket counted an earlier way instead of
	// keeping the greater. A bucket an earlier way filled and this one leaves
	// empty is still made, so that it is reported as zero.
	Counting() int64
}

// SessionUsageSource is an agent whose conversations are not files of lines
// and that measures them itself.
type SessionUsageSource interface {
	// NewSessionMeter measures one session from its start.
	NewSessionMeter() SessionMeter
}

// SessionMeter adds to a session's running totals what its conversations used
// since the last call. One it cannot reach adds nothing and is asked again.
type SessionMeter interface {
	Measure(session domain.Session, into Tally)
}

// LineMeter reads one file's lines into a session's running totals; source
// is the file's name in them.
type LineMeter interface {
	Line(line []byte, into Tally, source string)
}

// Tally is a session's running totals, as a LineMeter adds to them.
type Tally interface {
	// AddTokens adds to a bucket, which may exist already.
	AddTokens(key TokenKey, messages, input, output, cacheRead, cacheWrite int64)
	// Call counts one tool call; knowsErrors is whether the agent says which
	// calls failed.
	Call(key ToolKey, knowsErrors bool)
	// Uncalled makes a bucket without counting a call in it (RecountSource).
	Uncalled(key ToolKey)
	// Failed marks one of a bucket's calls as failed.
	Failed(key ToolKey)
	// Sample is a reading of one of the plan's windows.
	Sample(window string, used float64, resetsAt, observedAt int64)
}

// TokenKey is the bucket tokens are counted in.
type TokenKey struct {
	Source string
	Hour   int64
	Model  string
}

// ToolKey is the bucket tool calls are counted in.
type ToolKey struct {
	Source string
	Hour   int64
	Tool   string
}

// Follower is an agent whose conversation is not a file of lines, and that
// follows it itself, tail first when asked for older turns
// (Outbox.KeepEarlier): app.Transcripts.Follow for its sessions.
type Follower interface {
	Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks app.ChatAsks, emit func(app.ChatBatch) error) error
}

// WholeFollower is a Follower that sends its whole history on every attach,
// which no new agent's may (`agents_test.go`, sendsWholeHistory).
type WholeFollower interface {
	Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, emit func(app.ChatBatch) error) error
}

// Pager is a Follower whose conversation can also be read a page at a time:
// app.Transcripts.ReadPage for its sessions.
type Pager interface {
	ReadPage(session domain.Session, req app.TranscriptPageRequest) (app.TranscriptPage, error)
}

// PromptReader is an agent whose transcript gives the first message a person
// sent in a conversation, "" while there is none yet; an error is a
// transcript that is there and cannot be read.
type PromptReader interface {
	FirstPrompt(conversation string) (string, error)
}

// QuestionReader is an agent whose transcript says which question it is
// waiting on the person to answer: app.Transcripts.OpenQuestion.
type QuestionReader interface {
	OpenQuestion(conversation string) (domain.Decision, bool)
}

// CommandReader is an agent whose transcript says which shell commands it has
// asked to run and not had a result for: app.Transcripts.OpenCommands.
type CommandReader interface {
	OpenCommands(conversation string) []string
}

// CurrentReader is an agent that moves between conversations and whose
// files say which one it is in: app.Transcripts.CurrentConversation.
type CurrentReader interface {
	CurrentConversation(session domain.Session) string
}

// ServedReader is an agent that serves its conversation over an API of its
// own: app.Transcripts.ServedConversation.
type ServedReader interface {
	ServedConversation(ctx context.Context, session domain.Session) string
}

// SavedReader is an agent that writes a conversation down only once it holds
// something, and refuses to resume it before: app.Transcripts.SavedConversation.
type SavedReader interface {
	SavedConversation(session domain.Session) domain.Saving
}

// TeleportReader is an agent that can bring a conversation from its cloud:
// app.Transcripts.Teleported.
type TeleportReader interface {
	Teleported(dir string, since time.Time) string
}

// ConversationPattern is the name a session's conversation takes: the
// session's id, a UUID. Anything else is never put in a path.
var ConversationPattern = regexp.MustCompile(`^[0-9A-Za-z-]{1,64}$`)

// Newest is the most recently written of paths, so a conversation found in
// two folders is read from the one the CLI is writing, whatever order they
// were listed in. "" when none can be read.
func Newest(paths []string) string {
	var path string
	var at int64
	for _, candidate := range paths {
		info, err := os.Stat(candidate)
		if err != nil {
			continue
		}
		if modified := info.ModTime().UnixNano(); path == "" || modified > at || (modified == at && candidate < path) {
			path, at = candidate, modified
		}
	}
	return path
}
