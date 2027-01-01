// Package app is the session lifecycle: create, attach, restart, close, adopt.
// tmux, git and the screen classifier are ports, so the lifecycle is one
// readable sequence and each piece of machinery is replaceable and testable.
package app

import (
	"context"
	"errors"
	"io"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Terminals is the tmux server this runner owns.
type Terminals interface {
	// Available reports whether tmux can be used at all.
	Available(ctx context.Context) error
	// Create starts a detached tmux session in dir with window 0 running
	// command (empty for a plain shell), carrying env.
	Create(ctx context.Context, name, dir, command string, env map[string]string) error
	// NewWindow opens another window in the same session and directory and
	// returns its index. title names the window and keeps it so; empty lets
	// tmux name it after the program running in it.
	NewWindow(ctx context.Context, name, dir, title string) (int, error)
	// KillWindow closes one window.
	KillWindow(ctx context.Context, target string) error
	// Kill ends the whole tmux session.
	Kill(ctx context.Context, name string) error
	// List names the tmux sessions on this server.
	List(ctx context.Context) ([]string, error)
	// Has reports whether one tmux session exists.
	Has(ctx context.Context, name string) (bool, error)
	// Capture returns what the classifier reads: the visible text of a
	// window and the terminal title the program in it has set.
	Capture(ctx context.Context, target string) (Screen, error)
	// CaptureBody is Capture without the title, for a caller that already
	// has it from Panes.
	CaptureBody(ctx context.Context, target string) (string, error)
	// Panes lists every pane on this server with the fields a refresh
	// needs: one process for the whole host instead of one per session.
	// No server at all is an empty list.
	Panes(ctx context.Context) ([]Pane, error)
	// Windows lists a session's windows.
	Windows(ctx context.Context, name string) ([]domain.Window, error)
	// SendKeys types into a window.
	SendKeys(ctx context.Context, target, keys string) error
	// PressKeys presses named keys in a window, in order, by tmux's own names
	// (`Enter`, `C-c`): what a person presses that is not text.
	PressKeys(ctx context.Context, target string, keys []string) error
	// CaptureHistory is CaptureBody with up to lines lines of scrollback
	// above the visible screen. With colours, each line keeps its colours
	// and attributes as escape sequences, for a reader who scrolls back
	// through it as the terminal drew it.
	CaptureHistory(ctx context.Context, target string, lines int, colours bool) (string, error)
	// Launch replaces the program in a window with command, run in dir: the
	// program becomes the pane's own process on a fresh screen, and nothing
	// is typed to start it. An empty command is a plain shell.
	Launch(ctx context.Context, target, dir, command string) error
	// Paste pastes text into a window as a bracketed paste when the program
	// there asked for one, which is how a dropped file's path reaches an
	// agent in a local terminal. The id names the paste, so two at once
	// never share anything.
	Paste(ctx context.Context, target, id, text string) error
	// Attach runs `tmux attach` on a PTY and returns it. Closing the
	// returned Attachment detaches without touching the session. A
	// read-only attachment neither types into the pane nor sizes it.
	Attach(ctx context.Context, target string, size Size, readOnly bool) (Attachment, error)
}

// TerminalClients counts the clients attached to each tmux session right now,
// by session name, whoever attached them: the console's PTYs, and a person on
// the host (`runner sessions attach`, a bare `tmux attach`), whom the
// service never sees attach. A view's clients count for the session it
// watches. No server at all is none.
type TerminalClients interface {
	Clients(ctx context.Context) (map[string]int, error)
}

// Pane is one pane of the tmux server, as the poll loop sees it.
type Pane struct {
	// Session is the tmux session name.
	Session string
	Window  int
	Pane    int
	// Active marks the pane a `<session>:<window>` target addresses.
	Active bool
	// Title is what the program in the pane set through an OSC sequence.
	Title string
}

// Size is a terminal's dimensions.
type Size struct {
	Cols uint16
	Rows uint16
}

// Attachment is one PTY attached to a window: the bytes a browser sees.
type Attachment interface {
	io.ReadWriteCloser
	// Resize sets the PTY's size; tmux sizes the window to the client that
	// resized last (`window-size latest`, tmux.Config).
	Resize(size Size) error
	// Redraw asks the client behind this PTY to paint its whole screen again,
	// at the size it already has: what repairs a screen some of whose bytes
	// were lost on the way (the direct path closing mid-stream).
	Redraw() error
}

// Worktrees is git, at the granularity a session needs. A repository's store
// is bare and lives in its workspace's `repos/` (domain.Layout); a session's
// checkout is a worktree of it.
type Worktrees interface {
	// Ensure makes sure the repository's store exists on this host and that
	// ref, the branch a worktree is about to be made from, is fresh in it.
	Ensure(ctx context.Context, repo domain.Repository, remote, ref string) error
	// Has reports whether the repository's store is on this host, whole: the
	// difference between an Ensure that fetches and one that downloads it.
	Has(repo domain.Repository) bool
	// Add creates a worktree at path, on branch. A new branch is cut from
	// from, a full commit id the store holds, or from base when from is
	// empty.
	Add(ctx context.Context, repo domain.Repository, path, branch, base, from string, newBranch bool) error
	// Head is the commit a worktree has checked out.
	Head(ctx context.Context, path string) (string, error)
	// Remove deletes a worktree and prunes the record. A worktree already gone
	// from disk is only pruned.
	Remove(ctx context.Context, repo domain.Repository, path string, force bool) error
	// RemoveUnfinished is Remove for the worktree of a create that was cut
	// short, made for branch: half written or whole it goes, but for one with
	// work in it, which is domain.ErrHasWork: a change, or a commit that is
	// neither on origin nor in from ("" for nothing more).
	RemoveUnfinished(ctx context.Context, repo domain.Repository, path, branch, from string) error
	// Exists reports whether a worktree is still on disk. Someone on the host
	// may have deleted it by hand, and then the session cannot be pushed,
	// kept or restarted, only closed.
	Exists(path string) bool
	// Dirty reports uncommitted changes in a worktree.
	Dirty(ctx context.Context, path string) (bool, error)
	// Stray reports a commit checked out in a worktree that neither branch nor
	// origin has: one made on another branch, or on none. Pushing branch leaves
	// it behind.
	Stray(ctx context.Context, path, branch string) (bool, error)
	// Changes lists the files a worktree changed against where its branch
	// meets origin/<baseBranch>, or with uncommitted against its last
	// commit, untracked files included, without their patches. An untracked
	// file is counted only while fewer than counted files are named.
	Changes(ctx context.Context, path, baseBranch string, uncommitted bool, counted int) (domain.CheckoutChanges, error)
	// Patch reads one changed file's unified diff against base, and reports
	// false when it is longer than limit bytes: it is then not returned at
	// all, never cut.
	Patch(ctx context.Context, path, base string, file domain.ChangedFile, limit int) (patch string, ok bool, err error)
	// Push publishes the branch, and reports whether there was anything to
	// push at all.
	Push(ctx context.Context, path, branch string) (pushed bool, err error)
}

// Places is the work folder's own bookkeeping and the folders a session runs
// in: what is made, checked and removed around a session, as
// opposed to the git inside it.
type Places interface {
	// MakeSession makes a worktree session's folder (folder.Dir), with its marker
	// (`.oppenheimer/meta.json`) written before anything else goes in, and
	// the account and workspace folders above it with theirs when they are
	// new. A folder this session's marker already names (an earlier attempt
	// at the same create) is taken over; anything else at dir is refused.
	MakeSession(folder domain.SessionFolder) error
	// RemoveSession deletes a session's folder and everything in it, but
	// only when its marker names this session: anything else answers
	// domain.ErrNotOurs and is left as it is. A folder already gone is
	// nothing to do.
	RemoveSession(dir, sessionID string) error
	// CheckFolder reports whether a folder session's folder is usable: an
	// existing directory (domain.ErrNoSuchFolder, domain.ErrNotADirectory).
	// It looks and writes nothing.
	CheckFolder(path string) error
}

// Files is where a session's pasted files are kept on this host: under the
// runner's own home, never in the worktree, so an agent cannot commit one by
// accident and closing the session can drop them all.
type Files interface {
	// Save writes one file for a session and returns its absolute path.
	Save(sessionID, name string, data []byte) (string, error)
	// Delete removes one file, when the paste it was written for failed.
	Delete(sessionID, name string) error
	// Discard removes every file a session was given.
	Discard(sessionID string) error
}

// Screen is one capture of a window.
type Screen struct {
	// Body is the visible text of the pane.
	Body string
	// Title is what the program set through an OSC escape sequence; why it
	// is the signal to trust is manifest.RegionTitle.
	Title string
}

// Classifier turns a captured screen into a state and, when it sees one, the
// vendor login URL the console offers as a button.
type Classifier interface {
	Classify(screen Screen, agent domain.Agent) (domain.State, string)
}

// StoredSession is a session as the store kept it.
type StoredSession struct {
	domain.Session
	// Rebooted says the machine started again after the session was saved: a
	// session saved live was lost to that reboot, and a kept one is brought
	// back (RecoverKept).
	Rebooted bool
}

// Store persists the sessions across restarts. It is a cache — the control
// plane is the source of truth and tmux is the live registry — that exists so
// a runner which boots before the link comes up still knows which tmux
// session is which.
type Store interface {
	Load() ([]StoredSession, error)
	// Save is given every session there is.
	Save([]domain.Session) error
}

// Publisher receives state changes; the link forwards them to the control
// plane.
type Publisher interface {
	// SessionChanged carries a session as it now stands. One stopped before it
	// was made still has its Unfinished.
	SessionChanged(session domain.Session)
	// FirstPrompt carries a session's first message, read off the agent's
	// transcript, to the control plane as `prompt.first`. It
	// reports whether it took the message, and calls reported once the
	// control plane has it: only then is the session marked reported, so a
	// message offered before the link exists, or lost with the process
	// before it landed, is offered again.
	FirstPrompt(session domain.Session, text string, reported func()) bool
	// DecisionChanged carries what the session's agent now waits on the
	// person for, nil once nothing, to the control plane as `agent.decision`.
	// It is called when the pending decision appears, changes or clears.
	DecisionChanged(session domain.Session, decision *domain.Decision)
	// TerminalMatched reports that a terminal watch counted new matching
	// lines on the session's screen: count is every one it has counted so
	// far. The lines themselves never leave the host.
	TerminalMatched(sessionID, watchID string, count int)
}

// Notifier is the part of a Publisher that tells the person something on an
// agent's behalf (`runner sessions notify`), as `agent.notified`. Optional:
// a publisher with no link to a control plane has nobody to tell.
type Notifier interface {
	Notified(sessionID string, notice domain.Notice)
}

// FileSharer is the part of a Publisher that tells the control plane a
// session's agent shared a file (`runner sessions send-file`), as
// `file.shared`. Optional, like Notifier, but a runner with none still shows
// the file in the session's chat: the event is for bots, not the person.
type FileSharer interface {
	FileShared(sessionID string, file domain.SharedFile)
}

// PullWatcher is the part of a Publisher that tells the control plane which
// pull requests a session's agent wants to be woken by, as `pull.watched`.
// Optional, like Notifier.
type PullWatcher interface {
	PullWatched(sessionID string, watch domain.PullWatch)
}

// UsageReporter is the part of a Publisher that carries a session's usage
// to the control plane, as `usage.reported`: tokens per model, calls per
// tool and the plan's limits, as running totals. reported is called once
// the control plane has the payload. Optional, like Notifier.
type UsageReporter interface {
	UsageReported(sessionID string, payload domain.UsageReportedPayload, reported func())
}

// UsageReader is the part of Transcripts that measures what a session's
// agent did, off its own files: counts, model ids, tool names and the
// plan's limits, never what was said. Optional: a reader that measures
// nothing reports nothing.
type UsageReader interface {
	// Usage is the session's running totals so far.
	Usage(session domain.Session) domain.UsageTotals
	// PruneUsage forgets every session keep does not name.
	PruneUsage(keep map[string]bool)
}

// Listener hears each session the service saw move, after the change is
// written: a new state, or the end of it (a state that is not live). It runs
// on the caller's goroutine, so it must hand anything slow to one of its own.
type Listener interface {
	SessionMoved(session domain.Session, stateChanged bool)
}

// ProgramStatus is the agent's own word on what it is doing (OSC 7501),
// kept by the `pty` wrapper its window runs under. It outranks what the
// screen classifier reads, which stays the fallback for an agent that says
// nothing.
type ProgramStatus interface {
	// Wrap is the words that put a session's agent under the wrapper,
	// before its own command line; none leaves it unwrapped.
	Wrap(sessionID string) []string
	// Read returns what the session's agent last reported, while its
	// wrapper runs.
	Read(sessionID string) (domain.ProgramReport, bool)
	// Moved reports whether any agent may have reported since it was last
	// asked. It is asked often, so it reads no report.
	Moved() bool
	// Forget drops what a session that ended left behind.
	Forget(sessionID string)
}

// Wrappers are the `pty` wrapper processes this runner started, one around
// each session's agent. A wrapper whose pane is gone must not outlive it:
// an agent that ignores the hangup otherwise idles on the host for good.
type Wrappers interface {
	// Running lists the wrappers alive on this host. Only processes this
	// runner started are ever listed, never the user's own.
	Running(ctx context.Context) ([]Wrapper, error)
	// End hangs the wrapper's program up, gives it a grace period to save
	// its conversation and exit, then kills its process group and the
	// wrapper. It returns once they are gone or killed.
	End(ctx context.Context, wrapper Wrapper) error
}

// Wrapper is one running wrapper.
type Wrapper struct {
	// SessionID is the session whose report file it keeps.
	SessionID string
	Pid       int
	// Group is its program's process group; 0 once the program is gone.
	Group int
}

// SlashCommands lists the commands a project gives Claude Code, from the
// folder its agent runs in: what the chat composer's `/` menu offers beside
// the agent's built-ins. A folder with none, or one it cannot read, is an
// empty list, at most max of them.
type SlashCommands interface {
	InFolder(dir string, max int) []domain.SlashCommand
}

// Transcripts reads what an agent's own transcript says, on this host. The
// transcript is the CLI's. Two things leave the host from it: the first
// message, at most domain.FirstPromptMaxBytes of it, and, while a browser is
// attached to the session, its entries compacted for the chat view —
// what the same browser's terminal already shows.
type Transcripts interface {
	// FirstPrompt is the first message a person sent the agent in the
	// conversation it was launched under, or "" while there is none yet, for
	// an agent whose transcript this runner cannot read, or when the
	// transcript cannot be read at all. It is asked again on the next poll,
	// so a failure is only a later name.
	FirstPrompt(agent domain.Agent, conversation string) string
	// Follow sends the session's conversation's entries to emit, the history
	// first under Reset and then each one the agent appends, until ctx ends.
	// The session says where it is: its conversation's name, where its agent
	// serves it, or the directory it ran in. An
	// entry over entryMax bytes is left out and a batch holds at most
	// batchMax. A batch emit refuses is offered again. ErrNoChat when this
	// runner cannot read the agent's transcript.
	// asks is what the reader can ask for meanwhile (ChatAsks).
	Follow(ctx context.Context, session domain.Session, entryMax, batchMax int, asks ChatAsks, emit func(ChatBatch) error) error
	// ReadPage is one page of the session's conversation, read off its file
	// once, for a reader with no browser attached (`transcript.read`): the
	// same entries Follow sends, addressed by the conversation and a byte
	// offset into it. ErrNoChat when the agent keeps no file this runner
	// reads.
	ReadPage(session domain.Session, req TranscriptPageRequest) (TranscriptPage, error)
	// OpenQuestion is the agent's latest AskUserQuestion call that has no result
	// in the transcript yet, as the decision it asks; false when there is none,
	// or no transcript to read.
	OpenQuestion(agent domain.Agent, conversation string) (domain.Decision, bool)
	// OpenCommands is the shell commands the agent asked to run that have no
	// result in the transcript yet, as it wrote them: what a permission dialog
	// on its screen may be asking about.
	OpenCommands(agent domain.Agent, conversation string) []string
	// Teleported is the conversation an agent opened in dir on or after
	// since, by the name its CLI gave it: what a session that continues a
	// cloud one reads its transcript by, since the CLI names a teleported
	// conversation itself. "" while there is none yet, and for an agent whose
	// transcripts this runner cannot read.
	Teleported(agent domain.Agent, dir string, since time.Time) string
	// CurrentConversation is the conversation the session's window-0 agent
	// is in now, by the same rule its chat follows: the one it last said it
	// is in, which is not the one it was launched in once the person clears
	// or resumes another (Claude Code, through the runner's status line),
	// once that one's transcript exists; otherwise the one the session
	// holds. "" for an agent that never says.
	CurrentConversation(session domain.Session) string
	// SavedConversation reports whether the agent has written down the
	// conversation the session holds (Launch.Conversation), so a restart may
	// reopen it by name (Launch.Saved). SavingUnknown for an agent whose
	// conversations this runner does not look for that way.
	SavedConversation(session domain.Session) domain.Saving
	// ServedConversation is the conversation the session's agent, one that
	// serves its conversation (domain.Agent.ServesConversation), was last
	// heard working in: its process is listened to from the first ask until
	// it is no longer asked about, or ctx ends. "" while it has said nothing,
	// and for any other agent.
	ServedConversation(ctx context.Context, session domain.Session) string
}

// ChatAsks is what the reader of a followed conversation can ask for. The
// zero value is a reader that asks for nothing: it gets the whole history,
// with a preview of each image in its entry.
type ChatAsks struct {
	// Older is offsets, each asking for the turns before it, sent as batches
	// marked Older; a source that sends its whole history answers that
	// nothing is older.
	Older <-chan int64
	// Images is images an entry named, each asking for its preview, handed to
	// Image. With it, a source that can find an image again names it in the
	// entry (chat.ImageRef) instead of sending its preview there.
	Images <-chan ChatImageRef
	// Image takes the answer to one of Images, which is offered again when it
	// refuses. Set whenever Images is.
	Image func(ChatImage) error
	// ImageMax bounds an answer's Data.
	ImageMax int
}

// ChatImageRef is where an image of a conversation is: the byte offset of its
// line, its place among that line's images, and the subagent whose
// transcript it is, "" for the session's own.
type ChatImageRef struct {
	At      int64
	Index   int
	AgentID string
}

// ChatImage is the preview of an image asked for, a JPEG as base64; no Data
// when there is none to show.
type ChatImage struct {
	Ref  ChatImageRef
	Data string
}

// ChatBatch is a run of transcript entries for the chat view, each one the
// JSON of one compacted transcript line. Reset starts the history over.
type ChatBatch struct {
	Reset bool
	// History is where the history a Reset started stands: HistoryMore on
	// each of its batches while more is coming, HistoryEnd on the one that
	// reaches the transcript's end, "" on what follows live.
	History string
	// Before is where in the transcript what was sent starts, as a byte
	// offset: on a Reset that sends only the last turns, and on an older
	// page's last batch. 0 is the conversation from its first line.
	Before int64
	// Older marks a page of older turns asked for: HistoryMore while it is
	// coming, HistoryEnd on its last batch.
	Older   string
	Entries []string
	// Commands are the project's slash commands, on a batch that carries
	// Reset, for an agent that takes them; nil otherwise.
	Commands []domain.SlashCommand
}

// The values of ChatBatch.History.
const (
	HistoryMore = "more"
	HistoryEnd  = "end"
)

// TranscriptPageRequest is where a page of a conversation starts and what it
// may hold. Without Conversation the page is the conversation's tail; with
// the one a page was read from, the entries after After, a byte offset into
// it. A cursor that no longer applies is read from the start, Restarted.
type TranscriptPageRequest struct {
	Conversation string
	After        int64
	// Limit is the most entries, BytesMax the most bytes they add up to and
	// EntryMax the most one entry takes; one bigger is left out, Dropped.
	Limit    int
	BytesMax int
	EntryMax int
}

// TranscriptPage is a page of a conversation: the chat view's entries, oldest
// first, from the byte offset From to Next, which is where the page after it
// starts. Entries is never nil: the link carries an empty page as [].
type TranscriptPage struct {
	// Conversation names the conversation the page was read from, a digest of
	// where its file is; "" while the agent has written none.
	Conversation string
	Entries      []string
	From, Next   int64
	// AtEnd is a page that read all the agent has finished writing.
	AtEnd bool
	// Restarted is a page read from the start because the cursor asked with
	// no longer applied.
	Restarted bool
	// Dropped counts entries in the page's range left out of it.
	Dropped int
	// Partial is a page read from the middle by a transcriber that carries
	// state from line to line, which may not place every line in it.
	Partial bool
}

// ErrNoChat is a session whose agent's transcript this runner cannot follow.
var ErrNoChat = errors.New("no chat for this agent")

// NopPublisher drops events: the service's publisher until the link is set.
type NopPublisher struct{}

// SessionChanged implements Publisher.
func (NopPublisher) SessionChanged(domain.Session) {}

// FirstPrompt implements Publisher: nobody takes it.
func (NopPublisher) FirstPrompt(domain.Session, string, func()) bool { return false }

// DecisionChanged implements Publisher.
func (NopPublisher) DecisionChanged(domain.Session, *domain.Decision) {}

// TerminalMatched implements Publisher.
func (NopPublisher) TerminalMatched(string, string, int) {}

// LaunchGate holds an agent's launch while something is replacing that
// agent's executable, so a session never starts a CLI halfway through its
// update. Hold returns once the command may be started, and the release to
// call once it has; it never fails, because a launch late is better than a
// launch refused.
type LaunchGate interface {
	Hold(ctx context.Context, command string) (release func())
}

// Trust answers an agent's "do you trust this folder?" question before it is
// asked, for every launch: the folder is one the runner made or the person
// picked for the session, so the question only stands between them and the
// agent. It is best-effort: a launch whose folder could not be marked still
// starts, and the question is then on the screen for whoever opens it.
type Trust interface {
	Trust(agent domain.Agent, dir string) error
}

// ModelSettings writes a launch's model, and its effort level, in the
// settings file of an agent that takes neither on its command line, just
// before the agent starts (domain.Launch.ModelSetting). Best-effort, as Trust
// is: a file it cannot edit leaves the agent on the model it had.
type ModelSettings interface {
	SetModel(agent domain.Agent, setting domain.ModelSetting) error
}

// OwnInstructions reads what the person told an agent running in dir, in
// its own config, that a launch would otherwise replace: Codex's
// `developer_instructions`, which the runner's `-c` override of the same key
// sets outright (domain.Launch.OwnInstructions). "" is none, or an agent with
// no such key.
type OwnInstructions interface {
	OwnInstructions(agent domain.Agent, dir string) string
}

// AgentHandoffs are the files a missing agent's window writes when it starts
// its agent (domain.MissingAgentCommandLine): until then it drops what is
// typed, whether or not the agent is on the host yet.
type AgentHandoffs interface {
	// Marker is the file window `window` of session writes as it hands off,
	// cleared of any earlier launch's.
	Marker(session string, window int) string
	// Started says whether that window has handed off since its last
	// launch. It keeps saying so until the next launch: a read never takes
	// the answer away.
	Started(session string, window int) bool
	// Forget drops every handoff of a session that has ended.
	Forget(session string)
}
