package linkhandler

import (
	"context"
	"encoding/json"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
)

// recordingPort is the link as the handler sees it: what it sent, what it
// failed, each job run on a goroutine of its own.
type recordingPort struct {
	mu     sync.Mutex
	sent   []any
	failed []string
	jobs   sync.WaitGroup
}

func (p *recordingPort) Send(message any) error {
	p.mu.Lock()
	defer p.mu.Unlock()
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
func (p *recordingPort) Run(_ string, job func()) {
	p.jobs.Add(1)
	go func() {
		defer p.jobs.Done()
		job()
	}()
}
func (*recordingPort) Life() context.Context { return context.Background() }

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
}

func (s scriptedTurns) Run(ctx context.Context, _ domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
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
	host := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: t.TempDir(), ExecPolicies: policy, BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
	})
	port := &recordingPort{}
	return New(host, port, nil), port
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
	handler.Handle(turnMessage(t, "turn-1"))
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
	handler.Handle(turnMessage(t, "turn-2"))
	<-started
	body, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: "turn-2"})
	handler.Handle(link.Message{Type: link.TypeBotTurnStop, Raw: body})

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
	handler.Handle(turnMessage(t, "turn-3"))
	port.jobs.Wait()
	if len(port.failed) != 1 || port.failed[0] != "turn-3" || len(port.messages()) != 0 {
		t.Fatalf("failed %v sent %v", port.failed, port.messages())
	}
}

type modeOff struct{}

func (modeOff) Load() (domain.ExecPolicy, error) { return domain.ExecPolicy{Mode: domain.ExecOff}, nil }
func (modeOff) Save(domain.ExecPolicy) error     { return nil }
