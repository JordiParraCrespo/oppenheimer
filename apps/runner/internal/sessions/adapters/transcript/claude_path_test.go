package transcript

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

const pathConversation = "3f1c2b8e-4a5d-4c6e-9f70-1a2b3c4d5e6f"

// projectsWith is a `projects/` with folders other worktrees left, and the
// conversation in one of its own.
func projectsWith(tb testing.TB, folders int) (projects, file string) {
	tb.Helper()
	projects = tb.TempDir()
	for i := range folders {
		if err := os.Mkdir(filepath.Join(projects, fmt.Sprintf("-w-sessions-%d", i)), 0o700); err != nil {
			tb.Fatal(err)
		}
	}
	return projects, putConversation(tb, projects, "-w-own")
}

func putConversation(tb testing.TB, projects, folder string) string {
	tb.Helper()
	file := filepath.Join(projects, folder, pathConversation+".jsonl")
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		tb.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("{}\n"), 0o600); err != nil {
		tb.Fatal(err)
	}
	return file
}

func claudeFinder(tb testing.TB, projects string) func() string {
	tb.Helper()
	reader := New(Options{ClaudeProjects: projects})
	source, ok := reader.agents[domain.AgentClaude].(chat.Source)
	if !ok {
		tb.Fatal("Claude Code has no conversation reader")
	}
	find, ok := source.Finder(domain.Session{
		Agent: domain.AgentClaude, Launch: domain.Launch{Conversation: pathConversation},
	})
	if !ok {
		tb.Fatal("the session has no finder")
	}
	return find
}

// An open chat asks for its file three times a second for as long as it is
// open, so once the file is known a look must not cost more with every
// folder another worktree left behind.
func TestAKnownTranscriptIsFoundWithoutListingEveryProject(t *testing.T) {
	looks := func(folders int) float64 {
		projects, file := projectsWith(t, folders)
		find := claudeFinder(t, projects)
		if got := find(); got != file {
			t.Fatalf("found %q, want %q", got, file)
		}
		return testing.AllocsPerRun(20, func() { find() })
	}
	if few, many := looks(2), looks(400); many > few+5 {
		t.Fatalf("a look allocates %.0f times among 400 projects and %.0f among 2", many, few)
	}
}

// A transcript that went from where it was is looked for again at once.
func TestATranscriptThatMovedIsFoundAgain(t *testing.T) {
	projects, file := projectsWith(t, 2)
	find := claudeFinder(t, projects)
	if got := find(); got != file {
		t.Fatalf("found %q, want %q", got, file)
	}
	if err := os.Remove(file); err != nil {
		t.Fatal(err)
	}
	if got := find(); got != "" {
		t.Fatalf("found %q once the transcript was gone", got)
	}
	moved := putConversation(t, projects, "-w-moved")
	if got := find(); got != moved {
		t.Fatalf("found %q, want %q", got, moved)
	}
}

// A conversation Claude Code goes on writing in another folder is followed
// there, though the file in the first folder stays.
func TestATranscriptWrittenInANewFolderIsFollowedThere(t *testing.T) {
	projects, older := projectsWith(t, 2)
	paths, now := newClaudePaths(), time.Now()
	paths.now = func() time.Time { return now }
	reader := claudeReader{projects: projects, paths: paths}
	if got := reader.path(pathConversation); got != older {
		t.Fatalf("found %q, want %q", got, older)
	}
	past := time.Now().Add(-time.Hour)
	if err := os.Chtimes(older, past, past); err != nil {
		t.Fatal(err)
	}
	newer := putConversation(t, projects, "-w-renamed")
	now = now.Add(claudePathTTL)
	if got := reader.path(pathConversation); got != newer {
		t.Fatalf("found %q, want the folder written last, %q", got, newer)
	}
}

func BenchmarkFindTranscript(b *testing.B) {
	for _, folders := range []int{20, 300} {
		b.Run(fmt.Sprintf("%dfolders", folders), func(b *testing.B) {
			projects, _ := projectsWith(b, folders)
			find := claudeFinder(b, projects)
			for b.Loop() {
				find()
			}
		})
	}
}
