package linkhandler

// `bot.turn`: one turn of a bot run here as headless Claude Code, through
// the host service, which reads this host's own policy first. Its lines go
// back as `bot.turn.output` while it runs, batched, then one
// `bot.turn.ended`; it fails with `command.failed` and a BOTTURN_* code when
// it cannot start. `bot.turn.stop` ends it.

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// laneBotTurn is one lane per turn, as each command of `host.exec` has: a
// turn runs the moment it arrives and lasts as long as it lasts.
const laneBotTurn = "botturn:"

// botTurnFlushEvery is how long a line waits before it is sent: long enough
// to batch a burst of text deltas, short enough that the chat streams.
const botTurnFlushEvery = 80 * time.Millisecond

// botTurnBatchBytes is how many bytes of lines, counted as they are escaped
// in the message, one `bot.turn.output` takes before it is sent: inside a
// frame with room for the envelope. A line that alone is past it is dropped,
// as the control plane closes the whole link on a frame past
// link.MaxFrameBytes.
const botTurnBatchBytes = link.MaxFrameBytes - 16_384

// botTurnStoppedKept is how many stopped command ids are kept, so a stop that
// arrives before its turn has started still ends it.
const botTurnStoppedKept = 64

// botTurns are the turns running here, by command id, so a stop finds its
// turn and a retried `bot.turn` does not start it twice.
type botTurns struct {
	mu      sync.Mutex
	running map[string]*runningTurn
	stopped []string
	// link counts the links come up, so a turn received on one that has
	// gone, and not started before the next came up, does not run.
	link uint64
}

type runningTurn struct {
	cancel  context.CancelFunc
	stopped bool
}

// start registers a turn. It is false when the turn is already running; a
// turn stopped before it started is registered stopped, its context done.
func (t *botTurns) start(id string, link uint64, cancel context.CancelFunc) (*runningTurn, bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.running == nil {
		t.running = map[string]*runningTurn{}
	}
	if _, ok := t.running[id]; ok {
		return nil, false
	}
	turn := &runningTurn{cancel: cancel}
	if link != t.link {
		turn.stopped = true
		cancel()
	}
	for _, stopped := range t.stopped {
		if stopped == id {
			turn.stopped = true
			cancel()
		}
	}
	t.running[id] = turn
	return turn, true
}

// linkNow is the link a message being read now arrived on.
func (t *botTurns) linkNow() uint64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.link
}

// stop ends a running turn, or one that has not started yet.
func (t *botTurns) stop(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if turn, ok := t.running[id]; ok {
		turn.stopped = true
		turn.cancel()
		return
	}
	t.stopped = append(t.stopped, id)
	if len(t.stopped) > botTurnStoppedKept {
		t.stopped = t.stopped[len(t.stopped)-botTurnStoppedKept:]
	}
}

// stopAll ends every running turn: on a new link, as the control plane gave
// up on the turns of the one before, and nothing could stop them.
func (t *botTurns) stopAll() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.link++
	for _, turn := range t.running {
		turn.stopped = true
		turn.cancel()
	}
}

func (t *botTurns) wasStopped(turn *runningTurn) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return turn.stopped
}

func (t *botTurns) end(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.running, id)
}

func (h *Handler) botTurn(m link.BotTurn, onLink uint64) {
	ctx, cancel := context.WithCancel(h.port.Life())
	defer cancel()
	turn, fresh := h.turns.start(m.CommandID, onLink, cancel)
	if !fresh {
		return
	}
	defer h.turns.end(m.CommandID)
	if h.turns.wasStopped(turn) {
		_ = h.port.Send(link.BotTurnEnded{Type: link.TypeBotTurnEnded, CommandID: m.CommandID, Stopped: true})
		return
	}

	req := domain.BotTurnRequest{
		Account: h.account, Home: m.Home, Conversation: m.Conversation, Message: m.Message,
		SystemPrompt: m.SystemPrompt, Model: m.Model, Effort: m.Effort,
		Timeout: time.Duration(m.MaxSeconds) * time.Second,
	}
	// A guest's turn takes nothing of the home's, whatever else the message carries.
	req.Guest = m.Guest
	if m.Bot != nil && !req.Guest {
		files := domain.BotHomeFiles{
			Bot:    domain.BotHomeIdentity{ID: m.Bot.ID, Name: m.Bot.Name, WorkspaceID: m.Bot.WorkspaceID},
			Manual: m.Manual, UserFile: m.UserFile, TurnID: m.TurnID, Seeds: map[string]string{},
		}
		if m.Seed != nil {
			for name, content := range map[string]string{
				"SOUL.md": m.Seed.Soul, "INSTRUCTIONS.md": m.Seed.Instructions, "MEMORY.md": m.Seed.Memory,
			} {
				if content != "" {
					files.Seeds[name] = content
				}
			}
		}
		req.HomeFiles = &files
		req.Committed = h.sendBackup
	}
	if m.Credential != nil {
		req.APIKey, req.BaseURL, req.Bearer, req.Subscription = m.Credential.ApiKey, m.Credential.BaseURL, m.Credential.Bearer, m.Credential.Subscription
	}
	if m.Tools && h.tools != nil && !req.Guest {
		req.Tools = true
		req.Claimed = func() func() { return h.tools.opened(m.Home, m.CommandID, h.port) }
	}

	out := newTurnOutput(h.port, m.CommandID, cancel)
	end, err := h.host.BotTurn(ctx, req, out.add)
	out.flush()
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	var exitCode *int
	if end.ExitCode != nil {
		code := *end.ExitCode
		exitCode = &code
	}
	_ = h.port.Send(link.BotTurnEnded{
		Type: link.TypeBotTurnEnded, CommandID: m.CommandID,
		ExitCode: exitCode, Stopped: end.Stopped || h.turns.wasStopped(turn), TimedOut: end.TimedOut,
		Outputs: out.sentCount(), Stderr: end.Stderr, DurationMs: end.Duration.Milliseconds(),
	})
}

// botHomeWriteWait is how long a write from Settings waits for the bot's
// running turn to end; the control plane waits a little longer for the answer.
const botHomeWriteWait = 2 * time.Minute

// botHomeWrite is `bot.home.write`: a document from Settings into the
// home, answered `bot.home.written`, then the home's backup.
func (h *Handler) botHomeWrite(m link.BotHomeWrite) {
	ctx, cancel := context.WithTimeout(h.port.Life(), botHomeWriteWait)
	defer cancel()
	commit, backup, err := h.host.WriteHomeFile(ctx, m.Home, m.Bot, m.File, m.Content, m.Base, m.Step)
	if err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	_ = h.port.Send(link.BotHomeWritten{Type: link.TypeBotHomeWritten, CommandID: m.CommandID, Commit: commit})
	h.sendBackup(backup)
}

// document is a backup's document, or nil when the home had none to send.
func document(backup *domain.BotHomeBackup, key string) *string {
	if content, ok := backup.Documents[key]; ok {
		return &content
	}
	return nil
}

// sendBackup sends what a home holds after a commit. One lost while the
// link is down is replaced by the next commit's.
func (h *Handler) sendBackup(backup *domain.BotHomeBackup) {
	if backup == nil {
		return
	}
	entries := make([]link.BotHomeBackupEntries, 0, len(backup.Entries))
	for _, entry := range backup.Entries {
		entries = append(entries, link.BotHomeBackupEntries{Path: entry.Path, Bytes: entry.Bytes})
	}
	message := link.BotHomeBackup{
		Type: link.TypeBotHomeBackup, Bot: backup.Bot, Commit: backup.Commit, Step: backup.Step,
		Documents: link.BotHomeBackupDocuments{
			Soul: document(backup, "soul"), Instructions: document(backup, "instructions"), Memory: document(backup, "memory"),
		},
		Entries: entries,
	}
	// A frame past the link's limit is refused whole, so the listing gives
	// way first, then memory: the documents Settings shows are what matter.
	if !fitsFrame(message) {
		message.Entries = []link.BotHomeBackupEntries{}
	}
	if !fitsFrame(message) {
		message.Documents.Memory = nil
	}
	_ = h.port.Send(message)
}

// backupFrameMax leaves room under the link's frame limit for its envelope.
const backupFrameMax = link.MaxFrameBytes - 16*1024

// fitsFrame says whether a message encodes inside the link's frame, with
// room for its envelope.
func fitsFrame(message any) bool {
	encoded, err := json.Marshal(message)
	return err == nil && len(encoded) <= backupFrameMax
}

// turnOutput batches a turn's lines into `bot.turn.output` messages: sent
// when botTurnFlushEvery has passed since the first line waiting, when the
// batch is full, and at the end. A batch is taken and sent under one lock,
// so batches leave in order and a slow link slows the reading of the
// turn's output rather than piling it up. A batch the link does not take
// ends the turn: nobody is reading it.
type turnOutput struct {
	port      link.Port
	commandID string
	cancel    context.CancelFunc
	mu        sync.Mutex
	lines     []string
	bytes     int
	timer     *time.Timer
	sent      int
}

func newTurnOutput(port link.Port, commandID string, cancel context.CancelFunc) *turnOutput {
	return &turnOutput{port: port, commandID: commandID, cancel: cancel}
}

func (o *turnOutput) add(line string) {
	size := escapedSize(line)
	if size > botTurnBatchBytes {
		return
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if len(o.lines) > 0 && (len(o.lines)+1 > link.BotTurnOutputMaxLines || o.bytes+size > botTurnBatchBytes) {
		o.sendLocked()
	}
	o.lines = append(o.lines, line)
	o.bytes += size
	if o.timer == nil {
		o.timer = time.AfterFunc(botTurnFlushEvery, func() { _ = crash.Contain("sending a bot's turn", o.flush) })
	}
}

// flush sends what is waiting: on the timer, and once the turn has ended.
func (o *turnOutput) flush() {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sendLocked()
}

func (o *turnOutput) sendLocked() {
	if o.timer != nil {
		o.timer.Stop()
		o.timer = nil
	}
	if len(o.lines) == 0 {
		return
	}
	err := o.port.Send(link.BotTurnOutput{
		Type: link.TypeBotTurnOutput, CommandID: o.commandID, Seq: o.sent, Lines: o.lines,
	})
	o.lines, o.bytes = nil, 0
	if err != nil {
		o.cancel()
		return
	}
	o.sent++
}

// escapedSize is a line's size as a string in the message, with the comma
// that separates it from the next.
func escapedSize(line string) int {
	quoted, err := json.Marshal(line)
	if err != nil {
		return len(line) * 6
	}
	return len(quoted) + 1
}

// sentCount is how many batches went out.
func (o *turnOutput) sentCount() int {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.sent
}
