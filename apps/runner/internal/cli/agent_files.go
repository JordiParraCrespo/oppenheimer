package cli

import (
	"os"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"
)

// systemAgentFiles are the agents' files in the person's own homes, wherever
// the agents' own variables put them.
func systemAgentFiles(paths layout.Paths) sessions.AgentFiles {
	return sessions.AgentFiles{
		ClaudeConfig: claudeConfigPath(paths), ClaudeProjects: claudeProjectsPath(paths),
		CodexConfig:     agentHomeFile(paths, "CODEX_HOME", ".codex", "config.toml"),
		CodexSessions:   agentHomeFile(paths, "CODEX_HOME", ".codex", "sessions"),
		GrokSessions:    agentHomeFile(paths, "GROK_HOME", ".grok", "sessions"),
		QwenProjects:    agentHomeFile(paths, "QWEN_HOME", ".qwen", "projects"),
		HermesState:     agentHomeFile(paths, "HERMES_HOME", ".hermes", "state.db"),
		ZCodeDatabase:   zcodeDatabase(paths),
		ZCodeProviders:  zcodeProvidersPath(paths),
		AntigravityHome: antigravityHome(paths), AntigravitySettings: antigravitySettings(paths),
	}
}

// claudeConfigPath is where Claude Code keeps its global state: in
// `$CLAUDE_CONFIG_DIR` when that is set, the account's home otherwise. The
// agent runs in a tmux server started by this process, so it sees the same
// variable.
func claudeConfigPath(paths layout.Paths) string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, ".claude.json")
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".claude.json")
}

// claudeProjectsPath is where Claude Code keeps its transcripts, one folder
// per working directory: `projects/` under `$CLAUDE_CONFIG_DIR` when that is
// set, under `~/.claude` otherwise. Unlike its global state, which sits
// beside that folder in the home, the transcripts are inside it.
func claudeProjectsPath(paths layout.Paths) string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, "projects")
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".claude", "projects")
}

// zcodeDatabase is where ZCode keeps its conversations, under the person's
// home; "" when there is no home to look in.
func zcodeDatabase(paths layout.Paths) string {
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".zcode", "cli", "db", "db.sqlite")
}

// antigravityHome is where Antigravity (`agy`) keeps its conversations and
// workspace map, under the person's home; "" when there is no home to look in.
func antigravityHome(paths layout.Paths) string {
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, ".gemini", "antigravity-cli")
}

// antigravitySettings is agy's settings.json, where it keeps the folders it
// was told to trust; "" when there is no home to find it in.
func antigravitySettings(paths layout.Paths) string {
	if home := antigravityHome(paths); home != "" {
		return filepath.Join(home, "settings.json")
	}
	return ""
}

// agentHomeFile is name inside an agent CLI's home: `$<homeEnv>` when that is
// set, `~/<folder>` otherwise; "" when there is no home to look in.
func agentHomeFile(paths layout.Paths, homeEnv, folder, name string) string {
	if dir := os.Getenv(homeEnv); dir != "" {
		return filepath.Join(dir, name)
	}
	if paths.UserHome == "" {
		return ""
	}
	return filepath.Join(paths.UserHome, folder, name)
}

// zcodeProvidersPath is ZCode's personal provider file, whose
// `defaultModelSelection` a new ZCode starts from: under the folder
// `ZCODE_DATA_BASE_DIR` names, else the home (`provider-runtime-env.ts`,
// ZCode 4.0.0). "" when there is no home to find it in.
func zcodeProvidersPath(paths layout.Paths) string {
	base := os.Getenv("ZCODE_DATA_BASE_DIR")
	if base == "" {
		base = paths.UserHome
	}
	if base == "" {
		return ""
	}
	return filepath.Join(base, ".zcode", "v2", "provider_config.json")
}
