package linkhandler

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
)

// configReadingTurns holds the turn open and keeps the file its
// `--mcp-config` names, which the turn removes when it ends.
type configReadingTurns struct {
	started chan struct{}
	mu      sync.Mutex
	config  string
	args    []string
}

func (c *configReadingTurns) Run(ctx context.Context, process domain.BotTurnProcess, _ func(string)) (domain.BotTurnEnd, error) {
	c.mu.Lock()
	c.args = process.Args
	for i, arg := range process.Args {
		if arg == "--mcp-config" && i+1 < len(process.Args) {
			raw, _ := os.ReadFile(process.Args[i+1])
			c.config = string(raw)
		}
	}
	c.mu.Unlock()
	c.started <- struct{}{}
	<-ctx.Done()
	return domain.BotTurnEnd{Stopped: true}, nil
}

func toolsTurn(t *testing.T, id string) link.Message {
	t.Helper()
	body, err := json.Marshal(link.BotTurn{
		Type: link.TypeBotTurn, CommandID: id, Home: "juno", Message: "hi", Model: "model-placeholder", MaxSeconds: 60, Tools: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	return link.Message{Type: link.TypeBotTurn, Raw: body}
}

// sentOf waits for the first message of type T the handler sent.
func sentOf[T any](t *testing.T, port *recordingPort) T {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		for _, message := range port.messages() {
			if m, ok := message.(T); ok {
				return m
			}
		}
		time.Sleep(5 * time.Millisecond)
	}
	var zero T
	t.Fatalf("nothing of type %T was sent: %#v", zero, port.messages())
	return zero
}

// A turn with tools registers `runner mcp --bot <home>` with Claude Code,
// and a list or call made while it runs is asked on the turn's own command
// and answered by the control plane's reply to that request. When the turn
// ends, a call still waiting is told so at once rather than left to time
// out, and a new one is refused: no turn, no tools.
func TestABotsToolCallsTravelOnItsOwnTurnAndEndWithIt(t *testing.T) {
	turns := &configReadingTurns{started: make(chan struct{}, 1)}
	host := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: t.TempDir(), ExecPolicies: fullExec{}, BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return "/usr/bin/claude", nil },
		BotHomes:  &countingRepo{}, BotState: t.TempDir(),
		RunnerPath: "/opt/oppenheimer/runner", Socket: "/run/oppenheimer.sock",
	})
	port := &recordingPort{}
	bridge := NewToolBridge()
	handler := New(host, port, "", nil).WithTools(bridge)

	linktest.Deliver(t, handler, toolsTurn(t, "turn-tools"))
	<-turns.started
	turns.mu.Lock()
	config, args := turns.config, strings.Join(turns.args, " ")
	turns.mu.Unlock()
	for _, want := range []string{`"command":"/opt/oppenheimer/runner"`, `"args":["mcp","--bot","juno","--socket","/run/oppenheimer.sock"]`} {
		if !strings.Contains(config, want) {
			t.Fatalf("the MCP config = %s, missing %s", config, want)
		}
	}
	if !strings.Contains(args, "--allowedTools mcp__oppenheimer") {
		t.Fatalf("args = %s, the server's tools are not allowed", args)
	}

	ctx := context.Background()
	listed := make(chan []link.BotToolListedTools, 1)
	go func() {
		tools, err := bridge.List(ctx, "juno")
		if err != nil {
			t.Error(err)
		}
		listed <- tools
	}()
	list := sentOf[link.BotToolList](t, port)
	if list.CommandID != "turn-tools" {
		t.Fatalf("list asked on %q, not the turn's command", list.CommandID)
	}
	answer, _ := json.Marshal(link.BotToolListed{
		Type: link.TypeBotToolListed, CommandID: "turn-tools", RequestID: list.RequestID,
		Tools: []link.BotToolListedTools{{Name: "react", Description: "React to a message.", InputSchema: `{"type":"object"}`}},
	})
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotToolListed, Raw: answer})
	if tools := <-listed; len(tools) != 1 || tools[0].Name != "react" {
		t.Fatalf("listed %#v", tools)
	}

	// A second turn of the same bot waits for the home and is refused; the
	// running turn's tools stay its own throughout.
	linktest.Deliver(t, handler, toolsTurn(t, "turn-busy"))
	listOn := func() string {
		t.Helper()
		before := len(port.messages())
		got := make(chan error, 1)
		go func() {
			_, err := bridge.List(ctx, "juno")
			got <- err
		}()
		var asked link.BotToolList
		deadline := time.Now().Add(5 * time.Second)
		for asked.RequestID == "" && time.Now().Before(deadline) {
			for _, message := range port.messages()[before:] {
				if m, ok := message.(link.BotToolList); ok {
					asked = m
				}
			}
			time.Sleep(5 * time.Millisecond)
		}
		body, _ := json.Marshal(link.BotToolListed{Type: link.TypeBotToolListed, CommandID: asked.CommandID, RequestID: asked.RequestID})
		linktest.Deliver(t, handler, link.Message{Type: link.TypeBotToolListed, Raw: body})
		if err := <-got; err != nil {
			t.Fatal(err)
		}
		return asked.CommandID
	}
	if on := listOn(); on != "turn-tools" {
		t.Fatalf("while a second turn waits for the home, a list went on %q", on)
	}
	busy, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: "turn-busy"})
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotTurnStop, Raw: busy})
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		port.mu.Lock()
		failed := len(port.failed) > 0
		port.mu.Unlock()
		if failed {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the second turn was never refused")
		}
	}
	if on := listOn(); on != "turn-tools" {
		t.Fatalf("after a second turn was refused, a list went on %q", on)
	}

	// A call past the protocol's limit is refused here with why, never sent
	// to a control plane that would drop it unanswered.
	sent := len(port.messages())
	big, err := bridge.Call(ctx, "juno", "react", `{"text":"`+strings.Repeat("é", link.BotToolJSONMaxChars)+`"}`, "")
	if err != nil || !big.IsError || !strings.Contains(big.Text, "at most") || len(port.messages()) != sent {
		t.Fatalf("an oversized call = %+v, %v; sent %d more", big, err, len(port.messages())-sent)
	}

	called := make(chan error, 1)
	go func() {
		_, err := bridge.Call(ctx, "juno", "react", `{"emoji":"👍"}`, "toolu_1")
		called <- err
	}()
	call := sentOf[link.BotToolCall](t, port)
	if call.CommandID != "turn-tools" || call.Arguments != `{"emoji":"👍"}` || call.ToolUseID != "toolu_1" {
		t.Fatalf("call = %#v", call)
	}
	stop, _ := json.Marshal(link.BotTurnStop{Type: link.TypeBotTurnStop, CommandID: "turn-tools"})
	linktest.Deliver(t, handler, link.Message{Type: link.TypeBotTurnStop, Raw: stop})
	select {
	case err := <-called:
		if !isProblem(err, domain.ErrBotToolsNoTurn) {
			t.Fatalf("a call waiting when the turn ended = %v, want %v", err, domain.ErrBotToolsNoTurn)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("a call still waiting outlived its turn")
	}
	port.jobs.Wait()
	if _, err := bridge.List(ctx, "juno"); !isProblem(err, domain.ErrBotToolsNoTurn) {
		t.Fatalf("a list after the turn = %v, want %v", err, domain.ErrBotToolsNoTurn)
	}
}

func isProblem(err error, want *problem.Error) bool {
	var p *problem.Error
	return errors.As(err, &p) && p.Code == want.Code
}
