package app_test

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// A guest's turn (a contact's, a group's) is the one way a stranger's words
// reach the bot's host. It runs in an empty folder of the runner's, never in
// the home; with no tool of Claude Code's, no MCP server and no settings,
// CLAUDE.md or memory of the host's; on a host that runs no shell for bots;
// and lays out, registers and commits nothing, whatever the request carried.
// Breaks when a guest's turn runs in the home or the workspace, gets a tool,
// the bot's Oppenheimer tools or the host's settings, or needs `full`.
func TestAGuestsTurnRunsOutsideTheHomeWithNothingToReach(t *testing.T) {
	turns := &recordedTurns{}
	workspace, state := t.TempDir(), t.TempDir()
	repo := &recordedRepo{}
	svc := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: workspace, ExecPolicies: modePolicy(domain.ExecOff), BotTurns: turns,
		AgentPath: func(context.Context, string) (string, error) { return "/opt/claude", nil },
		BotHomes:  repo, BotState: state, RunnerPath: "/opt/runner", Socket: "/run/runner.sock",
	})
	req := aTurn
	req.Guest = true
	req.Tools = true
	req.HomeFiles = &domain.BotHomeFiles{
		Bot:    domain.BotHomeIdentity{ID: "b0a1c2d3-0000-4000-8000-000000000001", Name: "Juno", WorkspaceID: "org-1"},
		Manual: "# The owner's manual", UserFile: "About the owner", TurnID: "turn-1", Seeds: map[string]string{},
	}
	if _, err := svc.BotTurn(context.Background(), req, func(string) {}); err != nil {
		t.Fatal(err)
	}
	proc := turns.procs[0]
	if want := filepath.Join(state, "juno", app.BotGuestDir); proc.Dir != want {
		t.Fatalf("dir = %s, want %s", proc.Dir, want)
	}
	if entries, _ := os.ReadDir(proc.Dir); len(entries) != 0 {
		t.Fatalf("the guest's folder holds %d entries", len(entries))
	}
	if _, err := os.Stat(filepath.Join(workspace, domain.BotsDir)); !os.IsNotExist(err) {
		t.Fatal("the workspace's bots folder was made for a guest")
	}
	args := strings.Join(proc.Args, "\x00")
	for _, want := range [][]string{{"--tools", ""}, {"--setting-sources", ""}, {"--strict-mcp-config"}} {
		if !strings.Contains(args, strings.Join(want, "\x00")) {
			t.Fatalf("args %q lack %q", proc.Args, want)
		}
	}
	if slices.Contains(proc.Args, "--mcp-config") || slices.Contains(proc.Args, "--allowedTools") {
		t.Fatalf("a guest's run was handed tools: %q", proc.Args)
	}
	for _, want := range []string{"CLAUDE_CODE_DISABLE_CLAUDE_MDS=1", "CLAUDE_CODE_DISABLE_AUTO_MEMORY=1"} {
		if !slices.Contains(proc.Env, want) {
			t.Fatalf("env lacks %s", want)
		}
	}
	for _, entry := range proc.Env {
		if strings.HasPrefix(entry, "OPPENHEIMER_BOT") || strings.HasPrefix(entry, "OPPENHEIMER_SOCKET") {
			t.Fatalf("env carries %s", entry)
		}
	}
	if turns.prompts[0] != "You are Ledger." {
		t.Fatalf("the prompt file held %q", turns.prompts[0])
	}
}
