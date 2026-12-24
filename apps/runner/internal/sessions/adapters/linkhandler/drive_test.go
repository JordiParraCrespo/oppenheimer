package linkhandler

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link/linktest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

const (
	sessionUnderTest = "2ec946ef-7204-46ce-a722-6fa5904b371e"
	driveCommandID   = "44444444-4444-4444-8444-444444444444"
)

// driveHarness is the session route on a recording port, over in-memory
// tmux, with one session of agent created on a host whose policy is drivable.
type driveHarness struct {
	h         *Handler
	sent      *linktest.Port
	svc       *app.Service
	terminals *fake.Terminals
}

// fullHost is a host that lets a bot drive a terminal.
func fullHost() error { return nil }

func terminalHarness(t *testing.T, agent domain.Agent, drivable func() error) *driveHarness {
	t.Helper()
	terminals := fake.NewTerminals()
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: t.TempDir()},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(context.Background(), app.CreateInput{
		ID: sessionUnderTest, Repo: "acme-labs/site", BaseBranch: "main", Agent: agent,
	}); err != nil {
		t.Fatal(err)
	}
	sent := linktest.NewPort()
	return &driveHarness{
		h: New(Options{Sessions: svc, Drivable: drivable}, sent), sent: sent, svc: svc, terminals: terminals,
	}
}

func (p *driveHarness) drive(t *testing.T, body map[string]any) {
	t.Helper()
	body["type"] = link.TypeTerminalDrive
	body["commandId"], body["sessionId"] = driveCommandID, sessionUnderTest
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	linktest.Deliver(t, p.h, link.Message{Type: link.TypeTerminalDrive, Raw: raw})
}

// target is the session's window 0, where the fake keeps its screen.
func (p *driveHarness) target(t *testing.T) string {
	t.Helper()
	session, err := p.svc.Get(sessionUnderTest)
	if err != nil {
		t.Fatal(err)
	}
	return session.Target(0)
}

func (p *driveHarness) screen(t *testing.T) link.TerminalScreen {
	t.Helper()
	for _, sent := range p.sent.Sent() {
		if s, ok := sent.(link.TerminalScreen); ok && s.CommandID == driveCommandID {
			return s
		}
	}
	t.Fatalf("no terminal.screen in %+v", p.sent.Sent())
	return link.TerminalScreen{}
}

func (p *driveHarness) failed(t *testing.T) link.CommandFailed {
	t.Helper()
	for _, sent := range p.sent.Sent() {
		if f, ok := sent.(link.CommandFailed); ok && f.CommandID == driveCommandID {
			return f
		}
	}
	t.Fatalf("no command.failed in %+v", p.sent.Sent())
	return link.CommandFailed{}
}

// A bot drives a blank terminal: its text is typed and its keys pressed, and
// it gets the screen back once its pattern shows. A regression that typed the
// keys as text would leave a shell that never ran the command.
func TestABotTypesIntoATerminalAndReadsItBack(t *testing.T) {
	p := terminalHarness(t, domain.AgentShell, fullHost)
	p.drive(t, map[string]any{"text": "uptime", "keys": []any{"Enter"}, "waitSeconds": 0})

	screen := p.screen(t)
	if !strings.Contains(screen.Screen, "uptime<Enter>") {
		t.Fatalf("screen = %+v", screen)
	}
}

// A pattern already on the screen, or in the line just typed, is not the
// answer to what was typed: a password prompt left from a failed try must not
// read as the next one, or the bot answers before the program asks.
func TestAMatchAlreadyOnTheScreenIsNotTheAnswer(t *testing.T) {
	p := terminalHarness(t, domain.AgentShell, fullHost)
	p.terminals.Screens[p.target(t)] = "password: \n"
	p.drive(t, map[string]any{"text": "password: retry", "keys": []any{"Enter"}, "waitFor": "password:", "waitSeconds": 1})

	if screen := p.screen(t); screen.Matched {
		t.Fatalf("matched a prompt that was there before typing: %+v", screen)
	}
}

// A drive that only reads takes what is on the screen now.
func TestAReadMatchesWhatIsAlreadyThere(t *testing.T) {
	p := terminalHarness(t, domain.AgentShell, fullHost)
	p.terminals.Screens[p.target(t)] = "jordi@build-02:~$ "
	p.drive(t, map[string]any{"waitFor": "\\$ $", "waitSeconds": 1})

	if screen := p.screen(t); !screen.Matched {
		t.Fatalf("a read missed the prompt on screen: %+v", screen)
	}
}

// A retried approved drive arrives with the command id of its first try: it
// is answered from that try, and its text is not typed a second time.
func TestARetriedDriveIsNotTypedTwice(t *testing.T) {
	p := terminalHarness(t, domain.AgentShell, fullHost)
	p.drive(t, map[string]any{"text": "rm build", "keys": []any{"Enter"}, "waitSeconds": 0})
	p.screen(t)
	p.drive(t, map[string]any{"text": "rm build", "keys": []any{"Enter"}, "waitSeconds": 0})
	deadline := time.Now().Add(2 * time.Second)
	for p.screens() < 2 {
		if time.Now().After(deadline) {
			t.Fatal("the retry was not answered")
		}
		time.Sleep(time.Millisecond)
	}
	if got := strings.Count(p.terminals.Screens[p.target(t)], "rm build"); got != 1 {
		t.Fatalf("typed %d times", got)
	}
}

func (p *driveHarness) screens() int {
	count := 0
	for _, sent := range p.sent.Sent() {
		if s, ok := sent.(link.TerminalScreen); ok && s.CommandID == driveCommandID {
			count++
		}
	}
	return count
}

// The host's policy decides before anything is typed: a refusal is the
// command's answer, with its code, and a handler built without a policy
// refuses every drive. A regression that checked after typing, or treated a
// missing policy as allowing, would run a bot's command in a shell nobody
// let it drive.
func TestARefusedDriveTypesNothing(t *testing.T) {
	refusal := problem.New("TEST_001", 403, "refused")
	for name, drivable := range map[string]func() error{
		"refused":   func() error { return refusal },
		"no policy": nil,
	} {
		t.Run(name, func(t *testing.T) {
			p := terminalHarness(t, domain.AgentShell, drivable)
			p.drive(t, map[string]any{"text": "rm -rf ~", "keys": []any{"Enter"}, "waitSeconds": 0})

			failed := p.failed(t)
			if drivable != nil && failed.Code != refusal.Code {
				t.Fatalf("code = %s, want %s", failed.Code, refusal.Code)
			}
			for target, screen := range p.terminals.Screens {
				if strings.Contains(screen, "rm -rf") {
					t.Fatalf("typed into %s on a host that does not allow it", target)
				}
			}
		})
	}
	if !errors.Is(terminalHarness(t, domain.AgentShell, nil).h.drivable(), errNoDrivePolicy) {
		t.Fatal("a handler without a policy allowed a drive")
	}
}

// A coding agent's window is not a terminal to type commands into: its
// prompt has verbs of its own (send_to_session, answer_session).
func TestAnAgentSessionIsNotDrivenAsATerminal(t *testing.T) {
	p := terminalHarness(t, domain.AgentClaude, fullHost)
	p.drive(t, map[string]any{"text": "ls", "waitSeconds": 0})

	if failed := p.failed(t); failed.Code != domain.ErrNotTerminal.Code {
		t.Fatalf("code = %s, want %s", failed.Code, domain.ErrNotTerminal.Code)
	}
}
