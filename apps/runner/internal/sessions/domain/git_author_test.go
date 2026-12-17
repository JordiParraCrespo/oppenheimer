package domain_test

import (
	"maps"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// A session's commits are signed as its creator: author and committer both,
// and without a verified e-mail git keeps the machine's own. Breaking this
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
	nameOnly := domain.GitAuthor{Name: "Jordi Parra"}.Env()
	if _, ok := nameOnly["GIT_AUTHOR_EMAIL"]; ok || nameOnly["GIT_AUTHOR_NAME"] != "Jordi Parra" {
		t.Fatalf("an unverified e-mail was set: %v", nameOnly)
	}
	if (domain.GitAuthor{}).Env() != nil {
		t.Fatal("a session with no author overrides the machine's git config")
	}
}
