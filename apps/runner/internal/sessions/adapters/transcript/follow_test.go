package transcript_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chattest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// The follower's test kit, by the names these tests know it by.
type batches = chattest.Recorder

var (
	eventually = chattest.Eventually
	blockOf    = chattest.Block
	blocksOf   = chattest.Blocks
)

// followSession follows a session's chat with the reader opts make, until
// the test ends.
func followSession(t *testing.T, opts transcript.Options, session domain.Session, sink *batches) {
	t.Helper()
	chattest.Follow(t, transcript.New(opts), session, sink)
}

func follow(t *testing.T, projects string, sink *batches) {
	t.Helper()
	followSession(t, transcript.Options{ClaudeProjects: projects},
		domain.Session{Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: conversation}}, sink)
}

func TestTheChatIsTheHistoryThenEachLineTheAgentAppends(t *testing.T) {
	projects := write(t, snapshotLine, promptLine, answerLine)
	sink := &batches{}
	follow(t, projects, sink)
	eventually(t, "the history", func() bool { return len(sink.Entries()) == 2 })
	if !sink.Got[0].Reset {
		t.Fatal("the history must start with a reset")
	}

	path := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	// Half a line is held until the CLI finishes writing it.
	half := `{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Done."}]}}`
	_, _ = file.WriteString(half[:20])
	time.Sleep(700 * time.Millisecond)
	if n := len(sink.Entries()); n != 2 {
		t.Fatalf("a half-written line was sent: %d entries", n)
	}
	_, _ = file.WriteString(half[20:] + "\n")
	eventually(t, "the appended line", func() bool { return len(sink.Entries()) == 3 })
	if text := sink.Entries()[2]["message"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"]; text != "Done." {
		t.Fatalf("appended entry: %v", text)
	}
}

// The console holds a first load until the history has all come, and only
// the runner knows when that is: a read slowed by previews of screenshots
// pauses longer than any quiet the console could wait out. Regression: the
// batches said nothing, the console took the pause after the first 4MB read
// for the end, and drew a long chat once per read.
func TestAHistoryLongerThanOneReadSaysWhereItEnds(t *testing.T) {
	filler := strings.Repeat("y", 200<<10)
	lines := make([]string, 30) // about 6MB: two reads of the file
	for i := range lines {
		lines[i] = `{"type":"user","uuid":"u` + string(rune('a'+i%26)) + `","message":{"role":"user","content":"` + filler + `"}}`
	}
	projects := write(t, lines...)
	sink := &batches{}
	follow(t, projects, sink)
	ended := func() bool {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return len(sink.Got) > 0 && sink.Got[len(sink.Got)-1].History == app.HistoryEnd
	}
	eventually(t, "the end of the history", ended)
	if n := len(sink.Entries()); n != len(lines) {
		t.Fatalf("the history ended after %d of %d lines", n, len(lines))
	}
	sink.Mu.Lock()
	for i, batch := range sink.Got[:len(sink.Got)-1] {
		if batch.History != app.HistoryMore {
			t.Fatalf("batch %d of the history says %q, not that more is coming", i, batch.History)
		}
	}
	sink.Mu.Unlock()

	path := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer", conversation+".jsonl")
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	_, _ = file.WriteString(answerLine + "\n")
	eventually(t, "the appended line", func() bool { return len(sink.Entries()) == len(lines)+1 })
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	if last := sink.Got[len(sink.Got)-1]; last.History != "" {
		t.Fatalf("a line appended after the history says %q", last.History)
	}
}

// A history that is all there in one read ends on its first batch, so the
// console draws a short chat at once.
func TestAShortHistoryEndsOnItsFirstBatch(t *testing.T) {
	projects := write(t, promptLine, answerLine)
	sink := &batches{}
	follow(t, projects, sink)
	eventually(t, "the history", func() bool { return len(sink.Entries()) == 2 })
	sink.Mu.Lock()
	defer sink.Mu.Unlock()
	if first := sink.Got[0]; !first.Reset || first.History != app.HistoryEnd {
		t.Fatalf("first batch: reset %v, history %q", first.Reset, first.History)
	}
}

func TestABatchTheLinkRefusesIsOfferedAgain(t *testing.T) {
	projects := write(t, promptLine, answerLine)
	sink := &batches{Refuse: 2}
	follow(t, projects, sink)
	eventually(t, "the history after the refusals", func() bool { return len(sink.Entries()) == 2 })
}

func TestAConversationNotWrittenYetSaysSoAndWaits(t *testing.T) {
	projects := t.TempDir()
	sink := &batches{}
	follow(t, projects, sink)
	eventually(t, "an empty reset", func() bool {
		sink.Mu.Lock()
		defer sink.Mu.Unlock()
		return len(sink.Got) == 1 && sink.Got[0].Reset && len(sink.Got[0].Entries) == 0
	})
	dir := filepath.Join(projects, "-w")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, conversation+".jsonl"), []byte(promptLine+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the first message", func() bool { return len(sink.Entries()) == 1 })
}

func TestTheChatCarriesNoImageBytesSignaturesOrWholeFiles(t *testing.T) {
	big := strings.Repeat("x", 200<<10)
	lines := []string{
		`{"type":"user","uuid":"u","message":{"role":"user","content":[{"type":"text","text":"look"},{"type":"image","source":{"type":"base64","data":"` + big + `"}}]}}`,
		`{"type":"assistant","uuid":"a","message":{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"` + big + `"},{"type":"tool_use","id":"t1","name":"Write","input":{"file_path":"a.go","content":"` + big + `"}}]}}`,
		`{"type":"user","uuid":"r","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"` + big + `"}]}}`,
		`{"type":"attachment","attachment":{"type":"environment"}}`,
	}
	sink := &batches{}
	follow(t, write(t, lines...), sink)
	eventually(t, "three entries", func() bool { return len(sink.Entries()) == 3 })
	for _, batch := range sink.Got {
		for _, entry := range batch.Entries {
			if len(entry) > 16<<10 {
				t.Fatalf("an entry of %d bytes left the host", len(entry))
			}
		}
	}
	content := func(i int) []any { return sink.Entries()[i]["message"].(map[string]any)["content"].([]any) }
	if image := content(0)[1].(map[string]any); image["type"] != "image" || image["source"] != nil {
		t.Fatalf("image: %v", image)
	}
	if blocks := content(1); len(blocks) != 1 || blocks[0].(map[string]any)["name"] != "Write" || blocks[0].(map[string]any)["truncated"] != true {
		t.Fatalf("an empty thinking block is dropped and the written file cut: %v", blocks)
	}
	if result := content(2)[0].(map[string]any); result["tool_use_id"] != "t1" || result["truncated"] != true {
		t.Fatalf("tool result: %v", result)
	}
}

func TestTheChatCarriesTheTokensAnAnswerWasSent(t *testing.T) {
	lines := []string{
		`{"type":"user","uuid":"u","message":{"role":"user","content":"Go","usage":{"input_tokens":9}}}`,
		`{"type":"assistant","uuid":"a","message":{"role":"assistant","model":"claude-opus-5-5","content":[{"type":"text","text":"Done."}],"usage":{"input_tokens":4,"cache_creation_input_tokens":1200,"cache_read_input_tokens":38000,"output_tokens":310,"service_tier":"standard","server_tool_use":{"web_search_requests":0}}}}`,
	}
	sink := &batches{}
	follow(t, write(t, lines...), sink)
	eventually(t, "two entries", func() bool { return len(sink.Entries()) == 2 })
	message := func(i int) map[string]any { return sink.Entries()[i]["message"].(map[string]any) }
	if usage, ok := message(0)["usage"]; ok {
		t.Fatalf("a prompt carries no usage: %v", usage)
	}
	want := map[string]any{
		"input_tokens":                float64(4),
		"cache_creation_input_tokens": float64(1200),
		"cache_read_input_tokens":     float64(38000),
		"output_tokens":               float64(310),
	}
	usage, _ := message(1)["usage"].(map[string]any)
	if len(usage) != len(want) {
		t.Fatalf("only the counts are kept: %v", usage)
	}
	for key, value := range want {
		if usage[key] != value {
			t.Fatalf("usage[%s] = %v, want %v", key, usage[key], value)
		}
	}
}

func TestAnAgentWithNothingToFindHasNoChatToFollow(t *testing.T) {
	reader := transcript.New(transcript.Options{ClaudeProjects: t.TempDir()})
	none := func(app.ChatBatch) error { return nil }
	// A runner told nowhere Codex keeps its rollouts has none to read.
	err := reader.Follow(context.Background(), domain.Session{Agent: domain.AgentCodex, Worktree: t.TempDir()}, 1, 1, nil, none)
	if !errors.Is(err, app.ErrNoChat) {
		t.Fatalf("codex without its folder: %v", err)
	}
	// An OpenCode launched before the runner served its API has none to read.
	err = reader.Follow(context.Background(), domain.Session{Agent: domain.AgentOpenCode}, 1, 1, nil, none)
	if !errors.Is(err, app.ErrNoChat) {
		t.Fatalf("opencode without a server: %v", err)
	}
	// The blank terminal keeps no conversation at all.
	err = reader.Follow(context.Background(), domain.Session{Agent: domain.AgentShell}, 1, 1, nil, none)
	if !errors.Is(err, app.ErrNoChat) {
		t.Fatalf("shell: %v", err)
	}
}
