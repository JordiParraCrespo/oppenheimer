package domain

import (
	"encoding/base64"
	"regexp"
	"strings"
	"testing"
)

// tmux hands a window's line to the person's own shell, and fish reads `\'`
// inside single quotes as an escape: a launch line quoted a second time
// reached the agent changed, or ended the pane at once. With nothing but
// words, a pipe and base64, every shell reads the line alike, whatever the
// task holds.
func TestAMissingAgentsLineHoldsNothingAShellCouldReadItsOwnWay(t *testing.T) {
	task := `don't break "$HOME" \' \\ ; touch /tmp/x` + "\n`id`"
	line := Launch{Prompt: task, Permission: "auto"}.CommandLine(AgentClaude)
	got := MissingAgentCommandLine("claude", "oppenheimer-runner agents install claude", nil, line, "")
	if !regexp.MustCompile(`^echo [A-Za-z0-9+/=]+ \| base64 --decode \| sh$`).MatchString(got) {
		t.Fatalf("got %q, want only words, a pipe and base64", got)
	}
}

// The agent's window never hands over a shell: prompts and a bot's messages
// are typed there, and a shell would run them as commands.
func TestAMissingAgentsWindowNeverRunsAShell(t *testing.T) {
	script := missingAgentScript(t, MissingAgentCommandLine("claude", "oppenheimer-runner agents install claude", nil, "claude", ""))
	if strings.Contains(script, "SHELL") || strings.Contains(script, "/bin/sh") || strings.Contains(script, "bash") {
		t.Fatalf("the window runs %q, want nothing that reads typed text as commands", script)
	}
}

// An agent the runner does not install is not given a command to run that
// would fail.
func TestAMissingAgentWithNoInstallerSaysSoWithoutACommand(t *testing.T) {
	script := missingAgentScript(t, MissingAgentCommandLine("hermes", "", nil, "hermes", ""))
	if strings.Contains(script, "agents install") || !strings.Contains(script, "its own documentation") {
		t.Fatalf("got %q, want the documentation pointer and no install command", script)
	}
}

func missingAgentScript(t *testing.T, line string) string {
	t.Helper()
	encoded := strings.TrimSuffix(strings.TrimPrefix(line, "echo "), " | base64 --decode | sh")
	decoded, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	return string(decoded)
}

// A waiting window keeps its mark through a read of tmux, which knows nothing
// of it, as the runner lists or adopts windows: losing it let prompts into
// a window that drops them, reported as sent. Window 0 keeps it whatever
// tmux renames it to; a shell that takes a closed agent window's index does
// not take its mark.
func TestAWaitingWindowStaysWaitingThroughATmuxRead(t *testing.T) {
	recorded := []Window{
		{Index: 0, Name: "claude", Agent: true, Waiting: true},
		{Index: 1, Name: "shell"},
		{Index: 2, Name: "opencode", Waiting: true},
	}
	live := []Window{{Index: 0, Name: "sh", Agent: true}, {Index: 1, Name: "bash"}, {Index: 2, Name: "zsh"}}
	got := KeepWaiting(recorded, live)
	if !got[0].Waiting || got[1].Waiting || got[2].Waiting {
		t.Fatalf("kept %+v, want only window 0 waiting", got)
	}
	if live[0].Waiting {
		t.Fatal("KeepWaiting changed the windows it was given")
	}
}

// The window says it has started the agent only after it stops dropping
// input and has put the terminal back, right before the agent runs: the
// runner takes text for it from then on.
func TestAWaitingWindowWritesItsHandoffJustBeforeTheAgentRuns(t *testing.T) {
	script := missingAgentScript(t, MissingAgentCommandLine("claude", "", nil, "claude", "/run/handoffs/s 1.0"))
	handoff := strings.Index(script, ": >'/run/handoffs/s 1.0'")
	if handoff < 0 || handoff < strings.Index(script, `kill "$drop"`) || handoff > strings.Index(script, "exec claude") {
		t.Fatalf("the script is %q, want the handoff written after the reader stops and before the agent runs", script)
	}
}
