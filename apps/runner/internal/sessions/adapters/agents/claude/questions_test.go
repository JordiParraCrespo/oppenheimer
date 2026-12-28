package claude_test

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const (
	askLine     = `{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_ask","name":"AskUserQuestion","input":{"questions":[{"header":"Scope","question":"What should it cover?","multiSelect":false,"options":[{"label":"Tokens","description":"Only tokens"},{"label":"Everything"}]}]}}]}}`
	answerToAsk = `{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_ask","content":"User has answered your questions: \"What should it cover?\"=\"Tokens\"."}]}}`
)

func TestAnAskUserQuestionWithNoResultIsTheOpenQuestion(t *testing.T) {
	projects := write(t, promptLine, askLine)
	reader := readerOf(projects)

	decision, ok := reader.OpenQuestion(domain.AgentClaude, conversation)
	if !ok || decision.ID != "toolu_ask" || decision.Kind != domain.DecisionQuestionKind {
		t.Fatalf("open question = %+v, %v", decision, ok)
	}
	q := decision.Questions[0]
	if q.Question != "What should it cover?" || len(q.Options) != 2 || q.Options[1].Description != nil {
		t.Fatalf("question = %+v", q)
	}

	appendLine(t, projects, answerToAsk)
	if decision, ok := reader.OpenQuestion(domain.AgentClaude, conversation); ok {
		t.Fatalf("an answered question is still open: %+v", decision)
	}
}

// The dialog on the screen is told by the command as the agent wrote it, its
// lines and spaces kept; one already answered is no longer asked about.
func TestABashCallWithNoResultIsAnOpenCommand(t *testing.T) {
	projects := write(t, promptLine,
		`{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_a","name":"Bash","input":{"command":"npm test","description":"Test"}}]}}`,
		`{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_b","name":"Bash","input":{"command":"git add .\n git push\t--force"}}]}}`)
	reader := readerOf(projects)
	if got := reader.OpenCommands(domain.AgentClaude, conversation); !slices.Equal(got, []string{"npm test", "git add .\n git push\t--force"}) {
		t.Fatalf("open commands = %q", got)
	}
	appendLine(t, projects, `{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_a","content":"ok"}]}}`)
	if got := reader.OpenCommands(domain.AgentClaude, conversation); !slices.Equal(got, []string{"git add .\n git push\t--force"}) {
		t.Fatalf("open commands after a result = %q", got)
	}
}

func TestATranscriptWithNoQuestionHasNoneOpen(t *testing.T) {
	reader := readerOf(write(t, promptLine, answerLine))
	if _, ok := reader.OpenQuestion(domain.AgentClaude, conversation); ok {
		t.Fatal("a question with none asked")
	}
	if _, ok := reader.OpenQuestion(domain.AgentClaude, "../escape"); ok {
		t.Fatal("a question from a conversation name that is not one")
	}
}

func appendLine(t *testing.T, projects, line string) {
	t.Helper()
	path := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	if _, err := file.WriteString(line + "\n"); err != nil {
		t.Fatal(err)
	}
}
