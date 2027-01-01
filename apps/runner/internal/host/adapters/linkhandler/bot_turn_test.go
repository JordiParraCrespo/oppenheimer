package linkhandler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
)

// recordingPort is the link as the handler sees it: what it sent, what it
// failed, each job run on a goroutine of its own.
type recordingPort struct {
	mu     sync.Mutex
	sent   []any
	failed []string
	jobs   sync.WaitGroup
	// down refuses every batch of output, as a link that has gone.
	down bool
	// queued, when set, holds each job until it is closed: a lane still busy.
	queued chan struct{}
	// life, when set, is the account's: what watches on it stops with it.
	life context.Context
}

func (p *recordingPort) Send(message any) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if _, output := message.(link.BotTurnOutput); output && p.down {
		return errors.New("link down")
	}
	p.sent = append(p.sent, message)
	return nil
}
func (*recordingPort) SendFrame(context.Context, uint32, []byte) error { return nil }
func (*recordingPort) Streams() *link.Streams                          { return nil }
func (p *recordingPort) Fail(commandID string, _ error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.failed = append(p.failed, commandID)
}
func (p *recordingPort) Go(_ link.Body, job func()) { go job() }
func (p *recordingPort) Run(_ string, _ link.Body, job func()) {
	p.jobs.Add(1)
	go func() {
		defer p.jobs.Done()
		if p.queued != nil {
			<-p.queued
		}
		job()
	}()
}
func (p *recordingPort) Life() context.Context {
	if p.life != nil {
		return p.life
	}
	return context.Background()
}

func (p *recordingPort) messages() []any {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]any(nil), p.sent...)
}

type fullExec struct{}

func (fullExec) Load() (domain.ExecPolicy, error) {
	return domain.ExecPolicy{Mode: domain.ExecFull}, nil
}
func (fullExec) Save(domain.ExecPolicy) error { return nil }

// scriptedTurns prints count lines, then waits for its context when hold is
// set: a turn the person stops.
type scriptedTurns struct {
	count   int
	hold    bool
	started chan struct{}
	// lines, when set, are printed in place of count numbered ones.
	lines []string
	// ran counts the turns that reached the process.
	ran *atomic.Int32
}

func (s scriptedTurns) Run(ctx context.Context, _ domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	if s.ran != nil {
		s.ran.Add(1)
	}
	for _, l := range s.lines {
		line(l)
	}
	for i := range s.count {
		line(`{"n":` + strconv.Itoa(i) + `}`)
	}
	if s.started != nil {
		s.started <- struct{}{}
	}
	if s.hold {
		<-ctx.Done()
		return domain.BotTurnEnd{Stopped: true}, nil
	}
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

func turnHandler(t *testing.T, policy app.ExecPolicies, turns app.BotTurnRunner) (*Handler, *recordingPort) {
	t.Helper()
	return turnHandlerIn(t, t.TempDir(), policy, turns)
}

// turnHandlerIn is turnHandler over a workspace the test can write into.
func turnHandlerIn(t *testing.T, workspace string, policy app.ExecPolicies, turns app.BotTurnRunner) (*Handler, *recordingPort) {
	t.Helper()
	host := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: policy, BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &countingRepo{}, BotState: t.TempDir(),
	})
	port := &recordingPort{}
	return New(host, port, "", nil), port
}

// countingRepo commits every step, answering a hash of its own.
type countingRepo struct {
	mu sync.Mutex
	n  int
}

func (r *countingRepo) Init(context.Context, string, string, string) error { return nil }

func (r *countingRepo) Commit(context.Context, string, string, string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.n++
	return fmt.Sprintf("c0ffee%d", r.n), nil
}

func (*countingRepo) Bundle(context.Context, string, string, string) error { return nil }

func (*countingRepo) Restore(context.Context, string, string, string, string, string) error {
	return nil
}
func (*countingRepo) Contains(context.Context, string, string, string) (bool, error) {
	return true, nil
}

func turnMessage(t *testing.T, id string) link.Message {
	t.Helper()
	body, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: id, Home: "juno", Message: "hi", Model: "model-placeholder", MaxSeconds: 60,
	})
	if err != nil {
		t.Fatal(err)
	}
	return link.Message{Type: link.TypeBotTurn, Raw: body}
}

// Every line reaches the control plane, in order, in batches no larger
// than the link carries, numbered from 0, and the end counts the batches,
// so a lost one is seen.
func TestATurnsLinesArriveInOrderAndTheEndCountsTheBatches(t *testing.T) {
	const lines = link.BotTurnOutputMaxLines*2 + 7
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{count: lines})
	linktest.Deliver(t, handler, turnMessage(t, "turn-1"))
	port.jobs.Wait()

	sent := port.messages()
	var seen []string
	var batches int
	for i, message := range sent[:len(sent)-1] {
		out, ok := message.(link.BotTurnOutput)
		if !ok || out.Seq != i || len(out.Lines) > link.BotTurnOutputMaxLines {
			t.Fatalf("message %d = %#v", i, message)
		}
		seen = append(seen, out.Lines...)
		batches++
	}
	for i, line := range seen {
		if line != `{"n":`+strconv.Itoa(i)+`}` {
			t.Fatalf("line %d = %s", i, line)
		}
	}
	if len(seen) != lines {
		t.Fatalf("%d lines arrived, want %d", len(seen), lines)
	}
	end, ok := sent[len(sent)-1].(link.BotTurnEnded)
	if !ok || end.Outputs != batches || end.ExitCode == nil || *end.ExitCode != 0 || end.Stopped {
		t.Fatalf("end = %#v, batches %d", sent[len(sent)-1], batches)
	}
}

// Stop ends the turn, which then says it was stopped.
func TestAStoppedTurnEndsAsStopped(t *testing.T) {
	started := make(chan struct{}, 1)
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{count: 1, hold: true, started: started})
	linktest.Deliver(t, handler, turnMessage(t, "turn-2"))
	<-started
	body, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: "turn-2"})
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotTurnStop, Raw: body})

	waited := make(chan struct{})
	go func() { port.jobs.Wait(); close(waited) }()
	select {
	case <-waited:
	case <-time.After(5 * time.Second):
		t.Fatal("the turn did not end after its stop")
	}
	sent := port.messages()
	end, ok := sent[len(sent)-1].(link.BotTurnEnded)
	if !ok || !end.Stopped {
		t.Fatalf("end = %#v, want stopped", sent[len(sent)-1])
	}
}

// A turn the host refuses is answered with command.failed and nothing else.
func TestARefusedTurnIsAFailedCommand(t *testing.T) {
	handler, port := turnHandler(t, modeOff{}, scriptedTurns{count: 1})
	linktest.Deliver(t, handler, turnMessage(t, "turn-3"))
	port.jobs.Wait()
	if len(port.failed) != 1 || port.failed[0] != "turn-3" || len(port.messages()) != 0 {
		t.Fatalf("failed %v sent %v", port.failed, port.messages())
	}
}

type modeOff struct{}

func (modeOff) Load() (domain.ExecPolicy, error) { return domain.ExecPolicy{Mode: domain.ExecOff}, nil }
func (modeOff) Save(domain.ExecPolicy) error     { return nil }

func stopMessage(id string) link.Message {
	body, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: id})
	return link.Message{Type: link.TypeBotTurnStop, Raw: body}
}

func waitJobs(t *testing.T, port *recordingPort) {
	t.Helper()
	waited := make(chan struct{})
	go func() { port.jobs.Wait(); close(waited) }()
	select {
	case <-waited:
	case <-time.After(5 * time.Second):
		t.Fatal("the turn did not end")
	}
}

// A stop that arrives before its turn has started ends the turn without
// running it; dropping it ran a turn the person had already stopped.
func TestAStopBeforeTheTurnStartsEndsItUnrun(t *testing.T) {
	var ran atomic.Int32
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{count: 1, ran: &ran})
	linktest.Deliver(t, handler, stopMessage("turn-4"))
	linktest.Deliver(t, handler, turnMessage(t, "turn-4"))
	waitJobs(t, port)
	sent := port.messages()
	end, ok := sent[len(sent)-1].(link.BotTurnEnded)
	if ran.Load() != 0 || len(sent) != 1 || !ok || !end.Stopped {
		t.Fatalf("ran %d, sent %#v", ran.Load(), sent)
	}
}

// A new link ends the turns of the one before: the control plane failed
// them when it went and could not stop them, so they held the host's shell
// until their timeout.
func TestANewLinkEndsTheTurnsOfTheLinkBefore(t *testing.T) {
	started := make(chan struct{}, 1)
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{hold: true, started: started})
	linktest.Deliver(t, handler, turnMessage(t, "turn-5"))
	<-started
	handler.LinkUp()
	waitJobs(t, port)
	sent := port.messages()
	if end, ok := sent[len(sent)-1].(link.BotTurnEnded); !ok || !end.Stopped {
		t.Fatalf("end = %#v, want stopped", sent[len(sent)-1])
	}
}

// Batches are counted as their lines are escaped in the frame, so a batch
// of quote-heavy lines stays inside link.MaxFrameBytes, and a line that
// alone would not fit is dropped: the control plane closes the whole link
// on a frame past it.
func TestOutputFramesStayInsideTheLinkFrame(t *testing.T) {
	quotes := strings.Repeat(`"`, 100_000)
	tooBig := strings.Repeat("\x01", 100_000)
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{lines: []string{quotes, quotes, quotes, tooBig, quotes}})
	linktest.Deliver(t, handler, turnMessage(t, "turn-6"))
	waitJobs(t, port)
	lines := 0
	for _, message := range port.messages() {
		out, ok := message.(link.BotTurnOutput)
		if !ok {
			continue
		}
		frame, err := json.Marshal(out)
		if err != nil || len(frame) > link.MaxFrameBytes {
			t.Fatalf("frame of %d bytes", len(frame))
		}
		lines += len(out.Lines)
	}
	if lines != 4 {
		t.Fatalf("%d lines arrived, want the 4 that fit", lines)
	}
}

// A batch the link does not take ends the turn: nobody is reading it, and
// it would otherwise run on to its timeout.
func TestAnOutputTheLinkRefusesEndsTheTurn(t *testing.T) {
	started := make(chan struct{}, 1)
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{count: 1, hold: true, started: started})
	port.down = true
	linktest.Deliver(t, handler, turnMessage(t, "turn-7"))
	<-started
	waitJobs(t, port)
}

// A turn that arrived on a link that has since gone, and had not started
// when the next came up, ends unrun: the control plane failed it with the
// link, so it would hold the host's shell with nobody reading.
func TestATurnFromTheLinkBeforeDoesNotStartOnTheNext(t *testing.T) {
	var ran atomic.Int32
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{count: 1, ran: &ran})
	port.queued = make(chan struct{})
	linktest.Deliver(t, handler, turnMessage(t, "turn-8"))
	handler.LinkUp()
	close(port.queued)
	waitJobs(t, port)
	sent := port.messages()
	if end, ok := sent[len(sent)-1].(link.BotTurnEnded); ran.Load() != 0 || !ok || !end.Stopped {
		t.Fatalf("ran %d, sent %#v", ran.Load(), sent)
	}
}

// What breaks this: a runner whose route does not claim `bot.home.write`
// (it drops it as unknown, and every save from Settings waits out its
// timeout), or a write answered before it is on disk.
func TestAHomeWriteFromTheLinkIsAnsweredThenBackedUp(t *testing.T) {
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{})
	turn, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: "turn-1", Home: "juno", Message: "hi", Model: "model-placeholder", MaxSeconds: 60,
		TurnID: "t-1", Bot: &link.BotTurnBot{ID: "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5", Name: "Ledger", WorkspaceID: "ws-1"},
		Manual: "# Manual",
	})
	if err != nil {
		t.Fatal(err)
	}
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotTurn, Raw: turn})
	port.jobs.Wait()
	write, err := json.Marshal(link.BotHomeWrite{
		Type: link.TypeBotHomeWrite, CommandID: "write-1", Home: "juno", Bot: "5f0c6f3e-1111-4c5d-8e6f-70819203b4c5",
		File: "INSTRUCTIONS.md", Content: "Mondays.", Base: "", Step: "s-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotHomeWrite, Raw: write})
	port.jobs.Wait()

	if len(port.failed) != 0 {
		t.Fatalf("failed: %v", port.failed)
	}
	var written, backedUp bool
	for _, message := range port.sent {
		switch m := message.(type) {
		case link.BotHomeWritten:
			written = m.CommandID == "write-1"
		case link.BotHomeBackup:
			if m.Step == "settings s-1" {
				backedUp = written && m.Documents.Instructions != nil && *m.Documents.Instructions == "Mondays."
			}
		}
	}
	if !written || !backedUp {
		t.Errorf("sent %+v, want bot.home.written, then the backup with the new document", port.sent)
	}
}

// What breaks this: a backup past the link's frame limit, refused whole by
// the link, so Settings silently stops hearing what the bot wrote.
func TestABackupTooLargeForOneFrameDropsItsListingNotItsDocuments(t *testing.T) {
	handler, port := turnHandler(t, fullExec{}, scriptedTurns{})
	soul := strings.Repeat("<", domain.BotHomeDocumentMax)
	backup := &domain.BotHomeBackup{Bot: "b", Commit: "c0ffee1", Step: "turn t", Documents: map[string]string{"soul": soul}}
	for i := range domain.BotHomeBackupEntriesMax {
		backup.Entries = append(backup.Entries, domain.BotHomeFileEntry{Path: fmt.Sprintf("files/%d/%s", i, strings.Repeat("p", 400)), Bytes: 1})
	}
	handler.sendBackup(backup)
	sent, ok := port.sent[len(port.sent)-1].(link.BotHomeBackup)
	if !ok {
		t.Fatalf("sent %T", port.sent[len(port.sent)-1])
	}
	if !fitsFrame(sent) || len(sent.Entries) != 0 || sent.Documents.Soul == nil || *sent.Documents.Soul != soul {
		t.Errorf("entries %d, soul kept %v, fits %v", len(sent.Entries), sent.Documents.Soul != nil, fitsFrame(sent))
	}
}
