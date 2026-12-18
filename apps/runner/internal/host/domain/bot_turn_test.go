package domain

import (
	"slices"
	"strings"
	"testing"
)

// A turn with its own credential replaces any the runner was started with,
// so the bot never runs on the person's key by accident; a GLM key goes as
// a bearer token; every model variable is the turn's model, so Claude Code's
// background calls never ask GLM for an Anthropic model.
func TestATurnsEnvironmentCarriesItsOwnCredentialAndModel(t *testing.T) {
	base := []string{"PATH=/usr/bin", "ANTHROPIC_API_KEY=the-persons", "ANTHROPIC_BASE_URL=https://elsewhere", "ANTHROPIC_DEFAULT_HAIKU_MODEL=claude-haiku"}
	env := BotTurnRequest{Model: "glm-5", APIKey: "turn-key", BaseURL: "https://api.z.ai/api/anthropic", Bearer: true}.Env(base)

	for _, want := range []string{"PATH=/usr/bin", "ANTHROPIC_AUTH_TOKEN=turn-key", "ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic", "ANTHROPIC_DEFAULT_HAIKU_MODEL=glm-5", "ANTHROPIC_SMALL_FAST_MODEL=glm-5"} {
		if !slices.Contains(env, want) {
			t.Errorf("env lacks %s: %v", want, env)
		}
	}
	for _, gone := range []string{"ANTHROPIC_API_KEY=the-persons", "ANTHROPIC_BASE_URL=https://elsewhere", "ANTHROPIC_DEFAULT_HAIKU_MODEL=claude-haiku"} {
		if slices.Contains(env, gone) {
			t.Errorf("env kept %s", gone)
		}
	}
}

// A Claude subscription's token goes in as Claude Code's own token, in place
// of any the runner was started with, and never as an API key, which
// Anthropic refuses.
func TestATurnOnASubscriptionCarriesItsTokenAsClaudeCodesOwn(t *testing.T) {
	base := []string{"ANTHROPIC_API_KEY=the-persons", "CLAUDE_CODE_OAUTH_TOKEN=the-hosts"}
	env := BotTurnRequest{Model: "m", APIKey: "sk-ant-oat01-x", Subscription: true}.Env(base)
	if !slices.Contains(env, "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x") {
		t.Errorf("env lacks the token: %v", env)
	}
	for _, entry := range env {
		if strings.HasPrefix(entry, "ANTHROPIC_API_KEY=") || entry == "CLAUDE_CODE_OAUTH_TOKEN=the-hosts" {
			t.Errorf("env kept %s", entry)
		}
	}
}

// Without a credential the run keeps the host's own sign-in.
func TestATurnWithoutACredentialKeepsTheHostsSignIn(t *testing.T) {
	env := BotTurnRequest{Model: "m"}.Env([]string{"CLAUDE_CODE_OAUTH_TOKEN=host"})
	if !slices.Contains(env, "CLAUDE_CODE_OAUTH_TOKEN=host") {
		t.Fatalf("env = %v", env)
	}
}

// A first turn opens a conversation; a later one resumes it by its id.
func TestATurnResumesOnlyTheConversationItNames(t *testing.T) {
	if args := (BotTurnRequest{Model: "m"}).Args(""); slices.Contains(args, "--resume") || slices.Contains(args, "--continue") {
		t.Fatalf("a first turn resumed: %v", args)
	}
	args := BotTurnRequest{Model: "m", Conversation: "c-1"}.Args("/tmp/p")
	at := slices.Index(args, "--resume")
	if at < 0 || args[at+1] != "c-1" || slices.Contains(args, "--continue") {
		t.Fatalf("args = %v", args)
	}
}
