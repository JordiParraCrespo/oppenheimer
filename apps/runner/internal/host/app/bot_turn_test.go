package app_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

type modePolicy domain.ExecMode

func (m modePolicy) Load() (domain.ExecPolicy, error) {
	return domain.ExecPolicy{Mode: domain.ExecMode(m)}, nil
}
func (modePolicy) Save(domain.ExecPolicy) error { return nil }

// recordedTurns records what each run was started with, and what its prompt
// file held while it ran; hold, when set, keeps a run going until closed.
type recordedTurns struct {
	mu      sync.Mutex
	procs   []domain.BotTurnProcess
	prompts []string
	started chan struct{}
	hold    chan struct{}
}

func (r *recordedTurns) Run(ctx context.Context, proc domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	r.mu.Lock()
	r.procs = append(r.procs, proc)
	if at := slices.Index(proc.Args, "--append-system-prompt-file"); at >= 0 {
		body, _ := os.ReadFile(proc.Args[at+1])
		r.prompts = append(r.prompts, string(body))
	}
	r.mu.Unlock()
	if r.started != nil {
		r.started <- struct{}{}
	}
	if r.hold != nil {
		<-r.hold
	}
	line(`{"type":"result"}`)
	code := 0
	return domain.BotTurnEnd{ExitCode: &code}, nil
}

func turnService(t *testing.T, mode domain.ExecMode, turns app.BotTurnRunner, claude string) (*app.Service, string) {
	t.Helper()
	workspace := t.TempDir()
	return app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(mode), BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return claude, nil },
	}), workspace
}

func codeOf(err error) string {
	var prob *problem.Error
	if errors.As(err, &prob) {
		return prob.Code
	}
	return ""
}

var aTurn = domain.BotTurnRequest{
	Home: "juno", Message: "Run the report", SystemPrompt: "You are Ledger.", Model: "model-placeholder",
}

// A turn has a shell, so a host that has not let bots run anything (or only
// some programs) refuses it before anything is made or started.
func TestATurnNeedsTheHostsExecModeFull(t *testing.T) {
	for _, mode := range []domain.ExecMode{domain.ExecOff, domain.ExecAllowlist} {
		turns := &recordedTurns{}
		svc, workspace := turnService(t, mode, turns, "/usr/bin/claude")
		_, err := svc.BotTurn(context.Background(), aTurn, func(string) {})
		if codeOf(err) != domain.ErrBotTurnNeedsFull.Code {
			t.Fatalf("%s: err = %v, want %s", mode, err, domain.ErrBotTurnNeedsFull.Code)
		}
		if len(turns.procs) != 0 {
			t.Fatalf("%s: a run started", mode)
		}
		if _, err := os.Stat(filepath.Join(workspace, domain.BotsDir)); !os.IsNotExist(err) {
			t.Fatalf("%s: the bots folder was made", mode)
		}
	}
}

// Without Claude Code on the host the turn says so, with how to install it.
func TestATurnWithoutClaudeCodeSaysSo(t *testing.T) {
	svc, _ := turnService(t, domain.ExecFull, &recordedTurns{}, "")
	_, err := svc.BotTurn(context.Background(), aTurn, func(string) {})
	if codeOf(err) != domain.ErrBotTurnNoAgent.Code {
		t.Fatalf("err = %v, want %s", err, domain.ErrBotTurnNoAgent.Code)
	}
}

// A folder name that would leave `bots/` is refused before anything runs.
func TestATurnsFolderIsOneNameUnderBots(t *testing.T) {
	turns := &recordedTurns{}
	svc, _ := turnService(t, domain.ExecFull, turns, "/usr/bin/claude")
	bad := aTurn
	bad.Home = ".."
	_, err := svc.BotTurn(context.Background(), bad, func(string) {})
	if codeOf(err) != domain.ErrBotTurnFolder.Code || len(turns.procs) != 0 {
		t.Fatalf("err = %v, runs %d: want %s and no run", err, len(turns.procs), domain.ErrBotTurnFolder.Code)
	}
}

// The run starts in the bot's own folder, made on first use, with the
// message on stdin, the system prompt in a file that is gone afterwards, and
// the conversation resumed when the turn names one.
func TestATurnRunsInTheBotsFolderAndResumesItsConversation(t *testing.T) {
	turns := &recordedTurns{}
	svc, workspace := turnService(t, domain.ExecFull, turns, "/opt/claude")
	req := aTurn
	req.Conversation = "7d1f6c2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f"
	var lines []string
	end, err := svc.BotTurn(context.Background(), req, func(line string) { lines = append(lines, line) })
	if err != nil {
		t.Fatal(err)
	}
	proc := turns.procs[0]
	if want := filepath.Join(workspace, domain.BotsDir, "juno"); proc.Dir != want {
		t.Fatalf("dir = %s, want %s", proc.Dir, want)
	}
	if info, err := os.Stat(proc.Dir); err != nil || !info.IsDir() {
		t.Fatalf("the folder was not made: %v", err)
	}
	if proc.Program != "/opt/claude" || proc.Stdin != "Run the report" {
		t.Fatalf("program %q stdin %q", proc.Program, proc.Stdin)
	}
	if !strings.Contains(strings.Join(proc.Args, " "), "--resume "+req.Conversation) {
		t.Fatalf("args %v do not resume the conversation", proc.Args)
	}
	if turns.prompts[0] != "You are Ledger." {
		t.Fatalf("the prompt file held %q", turns.prompts[0])
	}
	file := proc.Args[slices.Index(proc.Args, "--append-system-prompt-file")+1]
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("the prompt file %s is still there", file)
	}
	if len(lines) != 1 || end.ExitCode == nil || *end.ExitCode != 0 {
		t.Fatalf("lines %v end %+v", lines, end)
	}
}

// A bot has one turn at a time on its host; a second is refused while the
// first runs, and another bot's is not held up by it.
func TestABotHasOneTurnAtATime(t *testing.T) {
	turns := &recordedTurns{started: make(chan struct{}, 2), hold: make(chan struct{})}
	svc, _ := turnService(t, domain.ExecFull, turns, "/usr/bin/claude")
	first := make(chan error, 1)
	go func() {
		_, err := svc.BotTurn(context.Background(), aTurn, func(string) {})
		first <- err
	}()
	<-turns.started

	// A turn waits a moment for its home (a job's end holds it briefly), then
	// says it is busy; the control plane's deadline cuts that wait here.
	waitCtx, cancelWait := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancelWait()
	if _, err := svc.BotTurn(waitCtx, aTurn, func(string) {}); codeOf(err) != domain.ErrBotTurnBusy.Code {
		t.Fatalf("second turn: err = %v, want %s", err, domain.ErrBotTurnBusy.Code)
	}
	other := aTurn
	other.Home = "vesta"
	otherDone := make(chan error, 1)
	go func() {
		_, err := svc.BotTurn(context.Background(), other, func(string) {})
		otherDone <- err
	}()
	<-turns.started
	close(turns.hold)
	if err := <-first; err != nil {
		t.Fatal(err)
	}
	if err := <-otherDone; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.BotTurn(context.Background(), aTurn, func(string) {}); err != nil {
		t.Fatalf("a turn after the first ended: %v", err)
	}
}
