package daemon

import (
	"fmt"
	"log/slog"
	"runtime/debug"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// slowCommand is how long a command may take, its wait in the lane included,
// before its line is worth reading even for one of quietCommands.
const slowCommand = 10 * time.Second

// quietCommands are the ones a console sends as somebody looks around or
// types, many a minute: their lines are for a runner at RUNNER_LOG_LEVEL=debug.
// Any other command changes something, and one that fails is always told.
var quietCommands = map[string]bool{
	link.TypeSessionInput: true, link.TypeSessionAttach: true, link.TypeSessionDetach: true,
	link.TypeAttachmentDirectOffer: true,
	link.TypeSessionWatch:          true, link.TypeSessionUnwatch: true, link.TypeSessionWindowsList: true,
	link.TypeTranscriptRead: true, link.TypeSessionChangesRead: true,
	link.TypeFsList: true, link.TypeFsFind: true,
	link.TypePortList: true, link.TypePortOpen: true,
	link.TypeDeviceAttach: true, link.TypeDeviceInput: true, link.TypeDesktopOpen: true,
	link.TypeBrowserAct: true, link.TypeComputerAct: true,
	link.TypeBotComputerLook: true, link.TypeBotComputerRead: true,
	link.TypeHostPreflight: true, link.TypeHostDiagnose: true, link.TypeSharedPreviewGet: true,
	link.TypeWhatsappAck: true, link.TypeWhatsappMediaGet: true, link.TypeTelegramAck: true,
}

// commandLog writes one line for each command off the link once it is over:
// what it was, how long it waited and ran, and how it ended. The zero value is
// ready to use.
type commandLog struct {
	mu sync.Mutex
	// running holds the commands at work now, by id, so a failure answered
	// from anywhere inside one ends up on its line.
	running map[string]*commandRun
}

type commandRun struct {
	subject link.Subject
	arrived time.Time
	started time.Time
	// failure is set by the first failure answered for it.
	failure *problem.Error
	// cut is set when a later command ended it before it was done.
	cut bool
}

// begin starts the clock of a command that arrived at arrived.
func (c *commandLog) begin(subject link.Subject, arrived time.Time) *commandRun {
	run := &commandRun{subject: subject, arrived: arrived, started: time.Now()}
	if subject.CommandID == "" {
		return run
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.running == nil {
		c.running = map[string]*commandRun{}
	}
	c.running[subject.CommandID] = run
	return run
}

// failed notes a failure on the line of the command it answers, and reports
// whether one is running: a failure of nothing at work has no line to be on.
func (c *commandLog) failed(commandID string, failure *problem.Error) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	run, ok := c.running[commandID]
	if ok && run.failure == nil {
		run.failure = failure
	}
	return ok
}

// cutShort notes that a stop or a close ended the command before it was done:
// it did not fail, and its line must not say that it finished either.
func (c *commandLog) cutShort(commandID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if run, ok := c.running[commandID]; ok {
		run.cut = true
	}
}

// end writes run's line.
func (c *commandLog) end(logger *slog.Logger, run *commandRun) {
	c.mu.Lock()
	// A command the control plane sent twice may be running twice.
	if c.running[run.subject.CommandID] == run {
		delete(c.running, run.subject.CommandID)
	}
	failure, cut := run.failure, run.cut
	c.mu.Unlock()

	waited, took := run.started.Sub(run.arrived), time.Since(run.started)
	attrs := []any{
		slog.Any("command", run.subject),
		slog.Duration("waited", waited.Round(time.Millisecond)), slog.Duration("took", took.Round(time.Millisecond)),
	}
	switch {
	case failure != nil:
		logger.Warn("command failed", append(attrs, slog.String("code", failure.Code), slog.String("detail", failure.Detail))...)
	case cut:
		logger.Info("command cut short", attrs...)
	case quietCommands[run.subject.Type] && waited+took < slowCommand:
		logger.Debug("command done", attrs...)
	default:
		logger.Info("command done", attrs...)
	}
}

// tracked is job as the command m: it has a line in the log, and a panic in it
// fails that one command instead of ending the runner, which every other
// session on the host is served by.
func (h *linkHandler) tracked(m link.Body, job func()) func() {
	subject, arrived := link.SubjectOf(m), time.Now()
	return func() {
		run := h.commands.begin(subject, arrived)
		defer h.commands.end(h.logger, run)
		defer h.survive(func() link.Subject { return subject })
		job()
	}
}

// survive is deferred around what a message does: it recovers a panic, keeps
// its stack in the log and answers the command as failed.
func (h *linkHandler) survive(about func() link.Subject) {
	reason := recover()
	if reason == nil {
		return
	}
	subject := about()
	h.logger.Error("a command panicked",
		slog.Any("command", subject), slog.Any("panic", reason), slog.String("stack", string(debug.Stack())))
	err := problem.ErrInternal.
		WithDetail("the runner hit a bug doing this (%s); its log on the host says where", subject.Type).
		WithCause(fmt.Errorf("panic: %v", reason))
	if subject.CommandID != "" && !answersThisHost(subject.Type) {
		h.fail(subject.CommandID, err)
	}
	if subject.Type == link.TypeSessionCreate {
		// As for any create that fails: the session it was making is over.
		h.reporter.Append(subject.SessionID, "session.failed", failurePayload(err))
	}
}

// run queues job, what m asks for, on lane.
func (h *linkHandler) run(lane string, m link.Body, job func()) {
	h.lanes.run(lane, h.tracked(m, job))
}

// beside runs job, what m asks for, on a goroutine of its own.
func (h *linkHandler) beside(m link.Body, job func()) { crash.Go("a command", h.tracked(m, job)) }
