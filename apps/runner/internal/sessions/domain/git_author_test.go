package domain_test

import (
	"maps"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session's commits are signed as its creator: author and committer both. Breaking this
// signs one account's work with another account's name on a shared machine.
func TestASessionsGitAuthorSignsItsCommits(t *testing.T) {
	full := domain.GitAuthor{Name: "Jordi Parra", Email: "jordi@example.com"}.Env()
	want := map[string]string{
		"GIT_AUTHOR_NAME": "Jordi Parra", "GIT_COMMITTER_NAME": "Jordi Parra",
		"GIT_AUTHOR_EMAIL": "jordi@example.com", "GIT_COMMITTER_EMAIL": "jordi@example.com",
	}
	if !maps.Equal(full, want) {
		t.Fatalf("env = %v", full)
	}
	// No verified e-mail: the address is empty, never the machine's, which on
	// a machine several accounts paired can be another account's.
	nameOnly := domain.GitAuthor{Name: "Jordi Parra"}.Env()
	if email, ok := nameOnly["GIT_COMMITTER_EMAIL"]; !ok || email != "" || nameOnly["GIT_AUTHOR_NAME"] != "Jordi Parra" {
		t.Fatalf("without a verified e-mail git would take the machine's: %v", nameOnly)
	}
	if (domain.GitAuthor{}).Env() != nil {
		t.Fatal("a session with no author overrides the machine's git config")
	}
}
