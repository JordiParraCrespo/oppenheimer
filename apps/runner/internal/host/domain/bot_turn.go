package domain

import (
	"net/http"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// A bot's turn run on this host (`bot.turn`). The codes are the protocol's,
// named in packages/shared's bot-turn.ts.
var (
	ErrBotTurnNeedsFull = problem.New("BOTTURN_001", http.StatusForbidden, "This host does not run bots' turns")
	ErrBotTurnNoAgent   = problem.New("BOTTURN_002", http.StatusFailedDependency, "Claude Code is not installed on this host")
	ErrBotTurnFolder    = problem.New("BOTTURN_003", http.StatusBadRequest, "The bot's folder is not usable")
	ErrBotTurnStart     = problem.New("BOTTURN_004", http.StatusFailedDependency, "The bot's turn could not be started")
	ErrBotTurnBusy      = problem.New("BOTTURN_005", http.StatusConflict, "The bot already has a turn running on this host")
	ErrBotHomeMissing   = problem.New("BOTTURN_006", http.StatusNotFound, "The bot has no home on this host yet")
	ErrBotHomeChanged   = problem.New("BOTTURN_007", http.StatusConflict, "The document changed on the host")
	ErrBotToolsNoTurn   = problem.New("BOTTURN_011", http.StatusNotFound, "No turn of this bot is running with Oppenheimer's tools")
	ErrBotToolsNoAnswer = problem.New("BOTTURN_012", http.StatusGatewayTimeout, "Oppenheimer did not answer the tool call")
)

// BotTurnRequest is one turn of a bot: a headless Claude Code run in the
// bot's own folder, continuing its conversation there when it names one.
type BotTurnRequest struct {
	// Account is whose link sent the turn: the jobs its home starts are that account's.
	Account string
	// Home names the bot's own folder under the workspaces' `bots/`.
	Home string
	// Conversation is Claude Code's conversation id to resume; empty opens one.
	Conversation string
	// Message is the turn's message, given on stdin.
	Message string
	// SystemPrompt is appended to Claude Code's own; empty appends nothing.
	SystemPrompt string
	Model        string
	Effort       string
	// APIKey, when set, is the run's credential, in its environment only;
	// empty uses the host's own Claude Code sign-in.
	APIKey string
	// BaseURL is an Anthropic-compatible endpoint; empty is Anthropic's.
	BaseURL string
	// Bearer sends APIKey as a bearer token, as GLM's endpoint takes it.
	Bearer bool
	// Subscription sends APIKey as a Claude subscription's token
	// (`claude setup-token`), which Claude Code takes as its own sign-in.
	Subscription bool
	Timeout      time.Duration
	// Home, when set, makes the folder the bot's home: laid out and
	// written before the run, put back and committed after it.
	HomeFiles *BotHomeFiles
	// Committed, when set, is handed the home's backup after the turn's
	// commit and before the home is let go, so the backup leaves ahead of
	// any write from Settings that waited for the turn.
	Committed func(*BotHomeBackup)
	// Tools hands the run the turn's Oppenheimer tools through `runner mcp`;
	// the service writes the file that registers it (MCPConfig).
	Tools bool
	// Claimed, when set, is called once the home is this turn's, and what it
	// answers when the turn ends, before the home is let go: a turn refused
	// as busy never reaches it, so it cannot take over the running one's tools.
	Claimed func() (done func())
	// Guest runs the turn for someone other than the bot's owner (a contact,
	// a group): outside the home, with none of Claude Code's tools, no MCP
	// server, none of the host's settings or CLAUDE.md files and no memory of
	// its own, so what they write never reaches a shell, a file or what the
	// owner keeps on this host. Such a turn has no HomeFiles and no Tools.
	Guest bool
	// MCPConfig, when set, is the file that registers `runner mcp` with the
	// run as the `oppenheimer` server, which serves the turn's Oppenheimer
	// tools; its calls are allowed without asking, since the control plane
	// asks the person for those that need it.
	MCPConfig string
}

// BotToolsServer is the MCP server's name, so Claude Code names the tools
// `mcp__oppenheimer__<name>`, as the control plane's manual says.
const BotToolsServer = "oppenheimer"

// BotTurnEnd is how a turn's run ended.
type BotTurnEnd struct {
	// ExitCode is nil when it did not exit on its own.
	ExitCode *int
	Stopped  bool
	TimedOut bool
	// Stderr is the last of what it printed there.
	Stderr   string
	Duration time.Duration
	// Backup is what the home holds after the turn's commit, nil for a
	// turn outside a home or a commit that failed.
	Backup *BotHomeBackup
}

// BotTurnProcess is the program a turn runs, as it is started.
type BotTurnProcess struct {
	Program string
	Args    []string
	Env     []string
	Dir     string
	Stdin   string
	Timeout time.Duration
}

// BotTurnStderrMax is how much of a turn's stderr is kept: its last bytes.
const BotTurnStderrMax = 8_192

// BotTurnPermissionMode is the permission mode a bot's turn runs in: the
// mode the person's own sessions take by default, so a bot on its host does
// what such a session would, without a person there to ask.
const BotTurnPermissionMode = "auto"

// Args are Claude Code's arguments for the turn, after the program: printed
// as stream-json with partial messages, so the chat streams; the message
// comes on stdin, and the system prompt from the file at promptFile, so
// neither meets the kernel's limit on one argument.
func (r BotTurnRequest) Args(promptFile string) []string {
	args := []string{
		"-p",
		"--output-format", "stream-json",
		"--verbose",
		"--include-partial-messages",
		"--permission-mode", BotTurnPermissionMode,
		"--model", r.Model,
	}
	if r.Effort != "" {
		args = append(args, "--effort", r.Effort)
	}
	if r.Conversation != "" {
		args = append(args, "--resume", r.Conversation)
	}
	if promptFile != "" {
		args = append(args, "--append-system-prompt-file", promptFile)
	}
	if r.Guest {
		// No tool of Claude Code's, no MCP server however configured, and
		// no settings file of the host's (its hooks, its permissions).
		return append(args, "--tools", "", "--strict-mcp-config", "--setting-sources", "")
	}
	if r.MCPConfig != "" {
		args = append(args, "--mcp-config", r.MCPConfig, "--allowedTools", "mcp__"+BotToolsServer)
	}
	return args
}

// guestVariables keep a guest's run from what Claude Code reads on its own:
// the CLAUDE.md files of the host's account and of the folders above, and
// the memory it keeps per folder.
var guestVariables = []string{
	"CLAUDE_CODE_DISABLE_CLAUDE_MDS=1",
	"CLAUDE_CODE_DISABLE_AUTO_MEMORY=1",
}

// modelVariables are the variables Claude Code picks a model through besides
// `--model`: its background calls and subagents. A turn pins them all to
// the turn's model, so a GLM bot never asks GLM for an Anthropic model.
var modelVariables = []string{
	"ANTHROPIC_MODEL",
	"ANTHROPIC_DEFAULT_OPUS_MODEL",
	"ANTHROPIC_DEFAULT_SONNET_MODEL",
	"ANTHROPIC_DEFAULT_HAIKU_MODEL",
	"ANTHROPIC_SMALL_FAST_MODEL",
	"CLAUDE_CODE_SUBAGENT_MODEL",
}

// credentialVariables are what a turn with its own credential replaces in
// the runner's environment, so a key or endpoint the runner was started
// with never mixes with the turn's.
var credentialVariables = []string{
	"ANTHROPIC_API_KEY",
	"ANTHROPIC_AUTH_TOKEN",
	"ANTHROPIC_BASE_URL",
	"CLAUDE_CODE_OAUTH_TOKEN",
}

// Env is the run's environment: the runner's own, the turn's credential in
// place of any it had, and its model pinned.
func (r BotTurnRequest) Env(base []string) []string {
	drop := map[string]bool{}
	for _, name := range modelVariables {
		drop[name] = true
	}
	if r.APIKey != "" {
		for _, name := range credentialVariables {
			drop[name] = true
		}
	}
	env := make([]string, 0, len(base)+len(modelVariables)+3)
	for _, entry := range base {
		name, _, _ := strings.Cut(entry, "=")
		if !drop[name] {
			env = append(env, entry)
		}
	}
	for _, name := range modelVariables {
		env = append(env, name+"="+r.Model)
	}
	if r.APIKey != "" {
		switch {
		case r.Subscription:
			env = append(env, "CLAUDE_CODE_OAUTH_TOKEN="+r.APIKey)
		case r.Bearer:
			env = append(env, "ANTHROPIC_AUTH_TOKEN="+r.APIKey)
		default:
			env = append(env, "ANTHROPIC_API_KEY="+r.APIKey)
		}
		if r.BaseURL != "" {
			env = append(env, "ANTHROPIC_BASE_URL="+r.BaseURL)
		}
	}
	if r.Guest {
		env = append(env, guestVariables...)
	}
	return append(env, "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1")
}

// WithHomeBin puts the home's `bin/` on PATH after the folders already
// there, so the bot's entry points run by name and never shadow a system
// program.
func WithHomeBin(env []string, home string) []string {
	bin := home + "/bin"
	for i, entry := range env {
		if value, ok := strings.CutPrefix(entry, "PATH="); ok {
			if value == "" {
				env[i] = "PATH=" + bin
			} else {
				env[i] = "PATH=" + value + ":" + bin
			}
			return env
		}
	}
	return append(env, "PATH=/usr/local/bin:/usr/bin:/bin:"+bin)
}
