package agents_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// notMoved are the agents still spread over the shared adapters. It only gets
// shorter, and an agent added now starts with a folder.
var notMoved = []domain.Agent{
	domain.AgentAntigravity, domain.AgentClaude, domain.AgentFx, domain.AgentHermes,
	domain.AgentMuse, domain.AgentOmp, domain.AgentOpenCode, domain.AgentPi, domain.AgentZCode,
}

// statesNotRead are the states an agent's rules do not tell yet, so the
// console says it does not know. It only gets shorter.
var statesNotRead = map[string][]domain.State{
	string(domain.AgentGrok): {domain.StateIdle, domain.StateWorking},
}

// Every agent the runner can start has a folder, so what one agent does has
// one place. Regression: a new agent added to the shared adapters, with
// nothing to say its folder is missing.
func TestEveryAgentHasAFolder(t *testing.T) {
	for _, agent := range domain.Agents() {
		if agent == domain.AgentShell {
			continue
		}
		_, err := os.Stat(string(agent))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Fatal(err)
		}
		switch moved, listed := err == nil, slices.Contains(notMoved, agent); {
		case !moved && !listed:
			t.Errorf("%s has no folder: make adapters/agents/%s (doc.go says what is in it)", agent, agent)
		case moved && listed:
			t.Errorf("%s has its folder: take it out of notMoved", agent)
		}
	}
}

// An agent's screens change between its versions, so each folder keeps
// screens it drew for every state the console acts on, and each must read as
// the state its name says. Regression: an agent whose question reads as
// working, so nobody is told it waits, or one added with no screen to show
// its rules were ever right.
func TestEveryAgentsSavedScreensReadAsTheStateTheyShow(t *testing.T) {
	classifier := manifest.New(manifest.Options{})
	for _, agent := range folders(t) {
		t.Run(agent, func(t *testing.T) {
			screens, err := filepath.Glob(filepath.Join(agent, "testdata", "screens", "*.txt"))
			if err != nil {
				t.Fatal(err)
			}
			seen := map[domain.State]bool{}
			for _, screen := range screens {
				name := strings.TrimSuffix(filepath.Base(screen), ".txt")
				state, _, _ := strings.Cut(name, "-")
				seen[domain.State(state)] = true
				title, err := os.ReadFile(strings.TrimSuffix(screen, ".txt") + ".title")
				if err != nil && !errors.Is(err, fs.ErrNotExist) {
					t.Fatal(err)
				}
				body, err := os.ReadFile(screen)
				if err != nil {
					t.Fatal(err)
				}
				got, _ := classifier.Classify(app.Screen{Body: string(body), Title: strings.TrimSpace(string(title))}, domain.Agent(agent))
				if string(got) != state {
					t.Errorf("%s reads as %q", name, got)
				}
			}
			for _, state := range []domain.State{domain.StateIdle, domain.StateWorking, domain.StateBlocked} {
				unread := slices.Contains(statesNotRead[agent], state)
				if unread && seen[state] {
					t.Errorf("%s %s is read now: take it out of statesNotRead", agent, state)
				}
				if !unread && !seen[state] {
					t.Errorf("no saved screen of %s %s: capture one with `tmux capture-pane -p` into testdata/screens/%s.txt", agent, state, state)
				}
			}
		})
	}
}

// An agent whose conversation the console shows keeps one it wrote, and the
// chat it reads as. The agent's own test compares them (chattest.Saved).
// Regression: a reader added on a guess at the format, with nothing real to
// hold it to.
func TestEveryAgentWithAReaderKeepsASavedChat(t *testing.T) {
	for _, agent := range folders(t) {
		if !readsConversations(t, agent) {
			continue
		}
		saved, err := os.Stat(filepath.Join(agent, "testdata", "chat.jsonl"))
		if err != nil || saved.Size() == 0 {
			t.Errorf("%s reads conversations and keeps none: save one under testdata, and the chat it reads as in testdata/chat.jsonl", agent)
		}
	}
}

// readsConversations is whether an agent's folder uses the readers' contract,
// whatever its files are called.
func readsConversations(t *testing.T, agent string) bool {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(agent, "*.go"))
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		source, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(source), `adapters/transcript/chat"`) {
			return true
		}
	}
	return false
}

// folders is every agent's folder here.
func folders(t *testing.T) []string {
	t.Helper()
	items, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	var agents []string
	for _, item := range items {
		if !item.IsDir() {
			continue
		}
		if !domain.Agent(item.Name()).Valid() {
			t.Errorf("%s is no agent the runner can start", item.Name())
			continue
		}
		agents = append(agents, item.Name())
	}
	if len(agents) == 0 {
		t.Fatal("no agent has a folder; the walk is broken, not the agents")
	}
	return agents
}
