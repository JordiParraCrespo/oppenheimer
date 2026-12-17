package app_test

import (
	"context"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/manifest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session reads its conversation in its own account's agent homes: B's
// first prompt is read from B's transcripts, and A's (which keeps the system
// homes) from the system's. Breaking this names one account's session from
// what was typed into another account's agent.
func TestASessionReadsItsTranscriptInItsAccountsHomes(t *testing.T) {
	system := &typedTranscripts{typed: map[string]string{}}
	own := &typedTranscripts{typed: map[string]string{}}
	link := &promptRecorder{}
	svc, err := app.New(app.Options{
		Terminals: fake.NewTerminals(), Worktrees: fake.NewWorktrees(), Classifier: manifest.New(manifest.Options{}),
		Places: fake.NewPlaces(), Layout: domain.Layout{Root: "/home/jordi/oppenheimer"},
		Publisher: link, Transcripts: system,
		Readers: func(account string) (app.AccountReaders, bool) {
			if account == "acct_b" {
				return app.AccountReaders{Transcripts: own}, true
			}
			return app.AccountReaders{}, false
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ForAccount("acct_b", nil).Create(context.Background(), app.CreateInput{
		Repo: "jordi/oppenheimer", BaseBranch: "main", Agent: domain.AgentClaude,
		Launch: domain.Launch{Conversation: conversation},
	}); err != nil {
		t.Fatal(err)
	}
	system.typeInto("what account A typed")
	svc.ReportFirstPrompts()
	if got := link.sent(); len(got) != 0 {
		t.Fatalf("B's session was named from the system homes' transcript: %v", got)
	}
	own.typeInto("what account B typed")
	svc.ReportFirstPrompts()
	if got := link.sent(); len(got) != 1 || got[0] != "what account B typed" {
		t.Fatalf("B's first prompt = %v", got)
	}
}
