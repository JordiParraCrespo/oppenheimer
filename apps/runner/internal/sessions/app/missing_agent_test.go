package app_test

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// A session whose agent is not on the host says how to install it and opens
// a shell tab beside it to do so, on every path that launches one: create,
// restart and an agent window. Launched as it was, the pane exited at once
// and took the session with it. The agent's own window never holds that
// shell: prompts and a bot's messages are typed there.
func TestAnAgentMissingFromTheHostWaitsBesideAShellTabToInstallItIn(t *testing.T) {
	ctx := context.Background()
	terminals := fake.NewTerminals()
	installed := map[string]bool{"claude": false, "codex": true, "opencode": false}
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: &memoryStore{}, Publisher: &recorder{}, Files: fake.NewFiles(), Places: fake.NewPlaces(),
		Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		AgentOnHost: func(command string) (bool, string) {
			return installed[command], "oppenheimer-runner agents install " + command
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(ctx, app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude, Launch: domain.Launch{Prompt: "fix the login"},
	})
	if err != nil {
		t.Fatalf("a session whose agent is missing was refused: %v", err)
	}
	waits := func(where, line string) {
		t.Helper()
		script := missingAgentScript(line)
		if !strings.Contains(script, "oppenheimer-runner agents install claude") || !strings.Contains(script, "fix the login") {
			t.Fatalf("%s runs %q, want the install notice, then claude with its task", where, script)
		}
	}
	shellTab := func(where string, windows []domain.Window, want int) {
		t.Helper()
		shells := 0
		for _, window := range windows {
			if window.Name == "shell" && window.Index != 0 {
				shells++
			}
		}
		if shells != want {
			t.Fatalf("%s has windows %+v, want %d shell tab(s) beside the agent", where, windows, want)
		}
	}
	waits("window 0", terminals.Launches[session.Target(0)].Command)
	shellTab("the new session", session.Windows, 1)

	// The waiting window drops what is typed, so a prompt, a bot's message or
	// a file for it is refused rather than reported as sent; the shell tab
	// takes keys as any tab does.
	notReady := func(what string, err error) {
		t.Helper()
		var prob *problem.Error
		if !errors.As(err, &prob) || prob.Code != domain.ErrNotReady.Code ||
			!strings.Contains(err.Error(), "oppenheimer-runner agents install claude") {
			t.Fatalf("%s while claude is missing: %v, want SESS_012 naming the install command", what, err)
		}
	}
	// Listing the windows, as the console does every few seconds, keeps the
	// mark tmux knows nothing of, and says how to install what is missing.
	listed, err := svc.Windows(ctx, session.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !listed[0].Waiting || listed[0].Install != "oppenheimer-runner agents install claude" {
		t.Fatalf("window 0 listed as %+v, want it waiting, with claude's install command", listed[0])
	}
	notReady("a prompt", svc.Send(ctx, session.ID, 0, "rm -rf build"))
	_, err = svc.PasteFile(ctx, session.ID, 0, "cmd-1", "text/plain", []byte("notes"))
	notReady("a file", err)
	_, err = app.NewChildren(app.ChildrenOptions{Sessions: svc, Terminals: terminals}).Tell(ctx, session.ID, "fix it")
	notReady("a message", err)
	if err := svc.Send(ctx, session.ID, session.Windows[1].Index, "ls"); err != nil {
		t.Fatalf("the shell tab refused keys: %v", err)
	}
	installed["claude"] = true
	if listed, _ := svc.Windows(ctx, session.ID); listed[0].Waiting || listed[0].Install != "" {
		t.Fatalf("once claude is installed window 0 lists as %+v, want it no longer waiting", listed[0])
	}
	if err := svc.Send(ctx, session.ID, 0, "fix it"); err != nil {
		t.Fatalf("once claude is installed its window refused a prompt: %v", err)
	}
	installed["claude"] = false

	if _, err := svc.Stop(ctx, session.ID); err != nil {
		t.Fatal(err)
	}
	restarted, err := svc.Restart(ctx, session.ID)
	if err != nil {
		t.Fatal(err)
	}
	waits("restarted window 0", terminals.CommandOf(restarted.TmuxName()))
	shellTab("the restarted session", restarted.Windows, 1)

	// An agent that is there launches as it always did, with no tab.
	window, err := svc.OpenWindow(ctx, session.ID, app.WindowInput{Agent: domain.AgentCodex})
	if err != nil {
		t.Fatal(err)
	}
	if line := terminals.Launches[session.Target(window.Index)].Command; missingAgentScript(line) != "" {
		t.Fatalf("an installed codex runs %q, want codex itself", line)
	}
	// It launched, so it is running: a lookup that later misses it (the
	// person's shell found it, the runner's PATH does not) refuses nothing.
	installed["codex"] = false
	if err := svc.Send(ctx, session.ID, window.Index, "fix it"); err != nil {
		t.Fatalf("a codex that launched was refused a prompt: %v", err)
	}
	after, _ := svc.Get(session.ID)
	shellTab("after opening codex", after.Windows, 1)

	// A missing one in a window of its own gets a tab too.
	if _, err := svc.OpenWindow(ctx, session.ID, app.WindowInput{Agent: domain.AgentOpenCode}); err != nil {
		t.Fatal(err)
	}
	after, _ = svc.Get(session.ID)
	shellTab("after opening a missing opencode", after.Windows, 2)
}

// missingAgentScript is the script a missing agent's window runs, "" when
// the line launches the agent itself.
func missingAgentScript(line string) string {
	encoded, ok := strings.CutPrefix(line, "echo ")
	if !ok {
		return ""
	}
	encoded, ok = strings.CutSuffix(encoded, " | base64 --decode | sh")
	if !ok {
		return ""
	}
	script, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return ""
	}
	return string(script)
}

// handoffs is an in-memory app.AgentHandoffs: the windows that have written
// their file.
type handoffs map[string]bool

func (h handoffs) key(session string, window int) string {
	return session + "." + strings.Repeat("|", window)
}

func (h handoffs) Marker(session string, window int) string {
	delete(h, h.key(session, window))
	return "/run/handoffs/" + h.key(session, window)
}

func (h handoffs) Started(session string, window int) bool {
	return h[h.key(session, window)]
}

func (h handoffs) Forget(session string) {
	for key := range h {
		if strings.HasPrefix(key, session+".") {
			delete(h, key)
		}
	}
}

// The agent landing on PATH is not the window starting it: the window may
// still wait on the install's lock, or for its next look, and drops what is
// typed until then. The regression: the console's card gave way, and a
// prompt was reported as sent, into a window that threw it away.
func TestAWaitingWindowTakesTextOnlyOnceItHasStartedItsAgent(t *testing.T) {
	ctx := context.Background()
	installed := false
	started := handoffs{}
	svc, err := app.New(app.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: &memoryStore{}, Publisher: &recorder{}, Files: fake.NewFiles(), Places: fake.NewPlaces(),
		Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		AgentOnHost: func(string) (bool, string) {
			return installed, "oppenheimer-runner agents install claude"
		},
		AgentStarted: started,
	})
	if err != nil {
		t.Fatal(err)
	}
	session, err := svc.Create(ctx, app.CreateInput{
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude, Launch: domain.Launch{Prompt: "fix the login"},
	})
	if err != nil {
		t.Fatal(err)
	}

	installed = true
	if listed, _ := svc.Windows(ctx, session.ID); !listed[0].Waiting || listed[0].Install != "" {
		t.Fatalf("installed but not started, window 0 lists as %+v, want waiting with nothing to install", listed[0])
	}
	var prob *problem.Error
	if err := svc.Send(ctx, session.ID, 0, "fix it"); !errors.As(err, &prob) || prob.Code != domain.ErrNotReady.Code {
		t.Fatalf("a prompt before the window started claude: %v, want SESS_012", err)
	}

	started[started.key(session.ID, 0)] = true
	if listed, _ := svc.Windows(ctx, session.ID); listed[0].Waiting {
		t.Fatalf("once the window started claude it lists as %+v, want it no longer waiting", listed[0])
	}
	if err := svc.Send(ctx, session.ID, 0, "fix it"); err != nil {
		t.Fatalf("once the window started claude a prompt was refused: %v", err)
	}
}
