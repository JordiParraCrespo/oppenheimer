package agenttrust_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agenttrust/trust/trusttest"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func read(t *testing.T, path string) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// The file is Claude Code's: marking one folder must leave every other key,
// and every other key of that folder's entry, as the CLI wrote it.
func TestTrustMarksTheFolderAndKeepsEverythingElse(t *testing.T) {
	home := t.TempDir()
	config := filepath.Join(home, ".claude.json")
	work := trusttest.WorkDir(t)
	before := `{"oauthAccount":{"email":"a@b.c"},"projects":{"/elsewhere":{"hasTrustDialogAccepted":false},"` +
		work + `":{"allowedTools":["Bash"]}}}`
	if err := os.WriteFile(config, []byte(before), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
		t.Fatal(err)
	}

	got := read(t, config)
	if got["oauthAccount"].(map[string]any)["email"] != "a@b.c" {
		t.Fatalf("lost the account: %v", got)
	}
	projects := got["projects"].(map[string]any)
	if projects["/elsewhere"].(map[string]any)["hasTrustDialogAccepted"] != false {
		t.Fatalf("changed another folder: %v", projects)
	}
	entry := projects[work].(map[string]any)
	if entry["hasTrustDialogAccepted"] != true || entry["allowedTools"] == nil {
		t.Fatalf("entry = %v", entry)
	}
	if info, _ := os.Stat(config); info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode().Perm())
	}
}

func TestTrustWritesTheFileWhenClaudeHasNoneYet(t *testing.T) {
	config := filepath.Join(t.TempDir(), ".claude.json")
	work := trusttest.WorkDir(t)

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
		t.Fatal(err)
	}

	entry := read(t, config)["projects"].(map[string]any)[work].(map[string]any)
	if entry["hasTrustDialogAccepted"] != true {
		t.Fatalf("entry = %v", entry)
	}
}

func TestTrustLeavesOtherAgentsAlone(t *testing.T) {
	config := filepath.Join(t.TempDir(), ".claude.json")

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentCodex, t.TempDir()); err != nil {
		t.Fatal(err)
	}

	if _, err := os.Stat(config); !os.IsNotExist(err) {
		t.Fatalf("wrote Claude's file for Codex: %v", err)
	}
}

// A folder already trusted is left as it is: the file is Claude Code's, and
// rewriting it on every launch only widens the window a concurrent save can
// race.
func TestTrustLeavesAFolderAlreadyTrustedUntouched(t *testing.T) {
	config := filepath.Join(t.TempDir(), ".claude.json")
	work := trusttest.WorkDir(t)
	before := `{"projects":{"` + work + `":{"hasTrustDialogAccepted": true}}, "zeta": 1, "alpha": 2}`
	if err := os.WriteFile(config, []byte(before), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
		t.Fatal(err)
	}

	if after, _ := os.ReadFile(config); string(after) != before {
		t.Fatalf("rewrote a trusted folder's file:\n%s", after)
	}
}

// `null` where a map belongs decodes to a nil map; marking a folder must
// still work rather than panic the runner mid-launch.
func TestTrustSurvivesNullWhereAMapBelongs(t *testing.T) {
	for _, before := range []string{`null`, `{"projects":null}`, `{"projects":{"/x":null}}`} {
		config := filepath.Join(t.TempDir(), ".claude.json")
		work := trusttest.WorkDir(t)
		if err := os.WriteFile(config, []byte(before), 0o600); err != nil {
			t.Fatal(err)
		}

		if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
			t.Fatalf("%s: %v", before, err)
		}

		entry := read(t, config)["projects"].(map[string]any)[work].(map[string]any)
		if entry["hasTrustDialogAccepted"] != true {
			t.Fatalf("%s: entry = %v", before, entry)
		}
	}
}

// A session is a worktree of the runner's bare clone. Claude Code lets the
// repository's `.claude/settings.json` pre-approve tools only once the
// repository itself is trusted, and otherwise asks again in the worktree,
// which holds `claude --cloud` until it times out; so both are marked.
func TestTrustMarksTheRepositoryOfAWorktree(t *testing.T) {
	for _, bare := range []bool{true, false} {
		work, repo := trusttest.WorktreeOf(t, bare)
		config := filepath.Join(t.TempDir(), ".claude.json")

		if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
			t.Fatal(err)
		}

		projects := read(t, config)["projects"].(map[string]any)
		for _, dir := range []string{work, repo} {
			if entry, _ := projects[dir].(map[string]any); entry["hasTrustDialogAccepted"] != true {
				t.Fatalf("bare=%v: %s not trusted: %v", bare, dir, projects)
			}
		}
	}
}

// Claude Code 2.1.31x asks "use this machine's settings in cloud sessions?"
// before `claude --cloud` creates a session; unanswered, every cloud start the
// runner makes waits on it until it times out.
func TestKeepCloudSettingsLocalAnswersTheQuestionOnce(t *testing.T) {
	config := filepath.Join(t.TempDir(), ".claude.json")
	if err := os.WriteFile(config, []byte(`{"oauthAccount":{"email":"a@b.c"}}`), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).KeepCloudSettingsLocal(); err != nil {
		t.Fatal(err)
	}

	got := read(t, config)
	if got["remoteHomeSettingsMode"] != "keep_local" {
		t.Fatalf("remoteHomeSettingsMode = %v, want keep_local", got["remoteHomeSettingsMode"])
	}
	if got["oauthAccount"].(map[string]any)["email"] != "a@b.c" {
		t.Fatalf("lost the account: %v", got)
	}
}

// The person's own answer is theirs: a runner that overwrote "forward" would
// stop sending the settings they chose to send.
func TestKeepCloudSettingsLocalLeavesTheirAnswer(t *testing.T) {
	config := filepath.Join(t.TempDir(), ".claude.json")
	if err := os.WriteFile(config, []byte(`{"remoteHomeSettingsMode":"forward"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).KeepCloudSettingsLocal(); err != nil {
		t.Fatal(err)
	}

	if got := read(t, config)["remoteHomeSettingsMode"]; got != "forward" {
		t.Fatalf("remoteHomeSettingsMode = %v, want forward kept", got)
	}
}

// A cloud start's checkout is removed after every start: what Claude Code
// kept about it must go with it, or each start leaves an entry in
// `~/.claude.json` and a folder under `projects/` behind for good. The
// other folders, and every other key, stay.
func TestForgetDropsTheFolderAndKeepsEverythingElse(t *testing.T) {
	home := t.TempDir()
	config := filepath.Join(home, ".claude.json")
	projectsDir := filepath.Join(home, "projects")
	work := trusttest.WorkDir(t)
	before := `{"oauthAccount":{"email":"a@b.c"},"projects":{"/elsewhere":{"hasTrustDialogAccepted":true},"` +
		work + `":{"hasTrustDialogAccepted":true}}}`
	if err := os.WriteFile(config, []byte(before), 0o600); err != nil {
		t.Fatal(err)
	}
	conversations := filepath.Join(projectsDir, strings.NewReplacer("/", "-", ".", "-", "_", "-").Replace(work))
	other := filepath.Join(projectsDir, "-elsewhere")
	for _, dir := range []string{conversations, other} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}

	agenttrust.New(agenttrust.Options{ClaudeConfig: config, ClaudeProjects: projectsDir}).Forget(work)

	got := read(t, config)
	if got["oauthAccount"].(map[string]any)["email"] != "a@b.c" {
		t.Fatalf("lost the account: %v", got)
	}
	projects := got["projects"].(map[string]any)
	if _, kept := projects[work]; kept {
		t.Fatalf("kept the removed folder: %v", projects)
	}
	if projects["/elsewhere"] == nil {
		t.Fatalf("dropped another folder: %v", projects)
	}
	if _, err := os.Stat(conversations); !os.IsNotExist(err) {
		t.Fatalf("conversations still on disk: %v", err)
	}
	if _, err := os.Stat(other); err != nil {
		t.Fatalf("removed another folder's conversations: %v", err)
	}
}

// A `~/.claude.json` kept in a dotfiles repository is a symlink into it;
// replacing the link with a copy would cut the dotfiles off from Claude Code.
func TestTrustKeepsASymlinkedClaudeConfigALink(t *testing.T) {
	dotfiles := filepath.Join(t.TempDir(), "claude.json")
	if err := os.WriteFile(dotfiles, []byte(`{"oauthAccount":{"email":"a@b.c"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	config := filepath.Join(t.TempDir(), ".claude.json")
	if err := os.Symlink(dotfiles, config); err != nil {
		t.Fatal(err)
	}
	work := trusttest.WorkDir(t)

	if err := agenttrust.New(agenttrust.Options{ClaudeConfig: config}).Trust(domain.AgentClaude, work); err != nil {
		t.Fatal(err)
	}

	if info, err := os.Lstat(config); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf(".claude.json is no longer a symlink: %v", err)
	}
	entry, _ := read(t, dotfiles)["projects"].(map[string]any)[work].(map[string]any)
	if entry["hasTrustDialogAccepted"] != true {
		t.Fatal("the folder was not trusted in the file the link names")
	}
}

// Claude's file is not Codex's: trusting a folder for one writes nothing for
// the other.
func TestTrustForCodexLeavesClaudeAlone(t *testing.T) {
	claude := filepath.Join(t.TempDir(), ".claude.json")
	codex := filepath.Join(t.TempDir(), "config.toml")
	store := agenttrust.New(agenttrust.Options{ClaudeConfig: claude, CodexConfig: codex})

	if err := store.Trust(domain.AgentCodex, trusttest.WorkDir(t)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(claude); !os.IsNotExist(err) {
		t.Fatalf("wrote Claude's file for Codex: %v", err)
	}
	if err := store.Trust(domain.AgentClaude, trusttest.WorkDir(t)); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(codex); strings.Count(string(raw), "[projects.") != 1 {
		t.Fatal("wrote Codex's file for Claude")
	}
}
