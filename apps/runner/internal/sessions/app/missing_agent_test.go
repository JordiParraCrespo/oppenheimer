package app_test

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session whose agent is not on the host opens a shell that says how to
// install it, on every path that launches one: create, restart and an agent
// window. Launched as it was, the pane exited at once and took the session
// with it, leaving the person nothing to type into.
func TestAnAgentMissingFromTheHostOpensAShellThatSaysHowToInstallIt(t *testing.T) {
	ctx := context.Background()
	terminals := fake.NewTerminals()
	installed := map[string]bool{"claude": false, "codex": true}
	svc, err := app.New(app.Options{
		Terminals: terminals, Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Store: &memoryStore{}, Publisher: &recorder{}, Files: fake.NewFiles(), Places: fake.NewPlaces(),
		Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		AgentOnHost: func(command string) (bool, string) {
			return installed[command], "runner agents install " + command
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
	// The shell, then the agent with the session's own launch, its first
	// task included, once it is installed.
	fallback := func(where, line string) {
		t.Helper()
		script := missingAgentScript(line)
		if !strings.Contains(script, "runner agents install claude") || !strings.Contains(script, "fix the login") {
			t.Fatalf("%s runs %q, want the install notice, a shell, then claude with its task", where, script)
		}
	}
	fallback("window 0", terminals.Launches[session.Target(0)].Command)

	if _, err := svc.Stop(ctx, session.ID); err != nil {
		t.Fatal(err)
	}
	restarted, err := svc.Restart(ctx, session.ID)
	if err != nil {
		t.Fatal(err)
	}
	if script := missingAgentScript(terminals.CommandOf(restarted.TmuxName())); !strings.Contains(script, "runner agents install claude") {
		t.Fatalf("restarted window 0 runs %q, want the install notice and a shell", script)
	}

	// An agent that is there launches as it always did.
	window, err := svc.OpenWindow(ctx, session.ID, app.WindowInput{Agent: domain.AgentCodex})
	if err != nil {
		t.Fatal(err)
	}
	if line := terminals.Launches[session.Target(window.Index)].Command; missingAgentScript(line) != "" {
		t.Fatalf("an installed codex runs %q, want codex itself", line)
	}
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
