package domain

import (
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// Launch is how a session's agent was started: the structured choices
// `session.create` carries, kept on the session so a restart
// reproduces the launch without asking anyone.
type Launch struct {
	Model      string `json:"model,omitempty"`
	Permission string `json:"permission,omitempty"`
	Effort     string `json:"effort,omitempty"`
	// EffortIsLevel marks Effort as the CLI's own level name. A launch saved
	// before effort was per model has it unset, and its Effort is one of the
	// old product stops ("medium" was Claude Code's `--effort high`); read
	// with the levels' meaning it would restart at a level nobody chose, so it
	// is not sent and the CLI runs at its own default.
	EffortIsLevel bool `json:"effortIsLevel,omitempty"`
	// Conversation names the agent's own conversation, so the transcript the
	// CLI keeps can be found and reopened later. It is the session's id: one
	// name both sides agree on, rather than the id the CLI would have picked
	// for itself and never told anyone.
	//
	// Resume reopens that conversation instead of starting one. The prompt is
	// dropped when it is set — a resumed session continues what was said, and
	// re-sending the first task would replay it.
	Conversation string `json:"conversation,omitempty"`
	Resume       bool   `json:"resume,omitempty"`
	// Saved says whether the agent has written Conversation down, for an
	// agent whose resume by id exits while there is nothing to reopen (Qwen
	// Code's `--resume <id>` before the first message): once written, a
	// resume reopens it by id (conversationReopen); before, it is created
	// again under the same id, since "the last one here" may be another's in
	// a shared folder. The runner looks at each restart, so it is never saved.
	// SavingUnknown, the zero value, keeps the agent's own resume.
	Saved Saving `json:"-"`
	// Teleport is a cloud session of the agent's own that this session
	// continues: the agent starts with its branch and history (`claude
	// --teleport <id>`) in place of a new conversation, and a resume reopens
	// what that left. It is saved, so a restart takes the resume form.
	Teleport string `json:"teleport,omitempty"`
	// TeleportSince is when the agent last opened the teleported
	// conversation, at a restart; zero is the session's creation. The CLI
	// names that conversation itself, so the runner finds it by the newest
	// transcript in the session's folder from then on and keeps its name in
	// Conversation, which every transcript reader reads it by.
	TeleportSince time.Time `json:"teleportSince,omitzero"`
	// Prompt is the first task, appended as the trailing positional so it is
	// in the process's arguments before it starts. It is kept
	// for restart only and never logged.
	Prompt string `json:"prompt,omitempty"`
	// Server is the agent's own local API, for an agent that keeps its
	// conversation behind one rather than in a file (OpenCode, whose TUI
	// serves it on a loopback port when it is given one). The chat view
	// follows the conversation through it. It is saved, so a runner
	// that restarted while the agent ran can still reach it, and chosen
	// again at each launch, since the port may be another process's by then.
	Server *AgentServer `json:"server,omitempty"`
	// StatusLine is the command Claude Code runs for its status line, the
	// runner's own `statusline`, which keeps the figures the CLI hands it
	// (the context, the plan's usage) for the chat. It is this host's, so it
	// is set at each launch and never saved.
	StatusLine string `json:"-"`
	// RemoteControl is the name Claude Code registers the session under with
	// Remote Control, so the Claude app and claude.ai/code reach it as well
	// as the console; "" registers none. It is the host's switch (`runner
	// remote-control`), read at each launch and never saved.
	RemoteControl string `json:"-"`
	// Wrap is what the agent's command line runs under: the runner's `pty`
	// wrapper, which answers the agent's OSC 7501 probe and keeps what it
	// reports. It names this host's binary, so it is set at each launch and
	// never saved.
	Wrap []string `json:"-"`
	// Note is the session note's path (Session.Note), handed to an agent that
	// does not find it on its own; "" hands none. Tools is the command of the
	// runner's MCP server (`runner mcp`), registered with every agent that
	// takes one on its command line; nil registers none. Both are this host's,
	// so they are set at each launch and never saved (briefing.go).
	Note  string   `json:"-"`
	Tools []string `json:"-"`
	// OwnInstructions is what the person told the agent in a key of its
	// config the briefing sets outright (Codex's developer_instructions),
	// kept ahead of the briefing's line. It is read at each launch and never
	// saved.
	OwnInstructions string `json:"-"`
}

// NamesConversation reports whether this agent's CLI takes the id of the
// conversation it starts (Claude Code's `--session-id`). One that does not
// is found by its folder: its transcript is the newest in the session's
// directory, and a restart resumes "the last" there. Two of those in one
// worktree cannot be told apart, so a second one would take the session's
// conversation over.
func (a Agent) NamesConversation() bool {
	return len(launchCatalog[a.CatalogID()].conversationCreate) > 0
}

// MovesConversation reports whether the session follows its agent when the
// agent leaves the conversation the session named for one of its own (Qwen
// Code on a `/clear`, found by the newest in a worktree session's folder).
func (a Agent) MovesConversation() bool { return a == AgentQwen }

// DropsTask reports whether a first task given to this agent never reaches
// it: its CLI takes none on the command line (ZCode) and the task is not a
// note for the person, as the blank terminal's is. A caller that requires a
// task refuses such an agent rather than start it idle.
func (a Agent) DropsTask() bool {
	m := launchCatalog[a.CatalogID()]
	return len(m.prompt) == 0 && !m.taskIsNote
}

// LoginTarget is one vendor login an agent's screen may show: a host,
// compared for equality, and a path the URL's path must start with when set.
type LoginTarget struct {
	Host string
	Path string
}

// LoginTargets are the logins this agent's screen may turn into a button, from
// the catalog; none for the blank terminal or an agent the catalog lacks.
func (a Agent) LoginTargets() []LoginTarget {
	return loginTargets[a.CatalogID()]
}

// ModelSetting is a launch's model as it goes in the agent's own settings
// file, for an agent that takes no model on its command line
// (launchMap.modelFile).
type ModelSetting struct {
	// File names the file and how it is edited: `zcode`.
	File  string
	Model string
	// Level is the effort level chosen, "" when none was or the model does
	// not offer it; Levels are the ones the model offers, in the catalog's
	// order from faster to smarter.
	Level  string
	Levels []string
}

// ModelSetting is what the launch writes in agent's settings file before
// it starts, and false when there is nothing to write: an agent that takes
// its model on argv, a launch that names no model (the host's saved choice
// stands), or a model the catalog does not list, since its id is then a
// caller's and not catalog data.
func (l Launch) ModelSetting(agent Agent) (ModelSetting, bool) {
	m, ok := launchCatalog[agent.CatalogID()]
	if !ok || m.modelFile == "" || l.Model == "" {
		return ModelSetting{}, false
	}
	levels, listed := m.effortLevels[l.Model]
	if !listed && l.Model != m.defaultModel {
		return ModelSetting{}, false
	}
	setting := ModelSetting{File: m.modelFile, Model: l.Model, Levels: slices.Clone(levels)}
	if l.EffortIsLevel && slices.Contains(levels, l.Effort) {
		setting.Level = l.Effort
	}
	return setting, true
}

// Env is the environment the chosen permission and effort levels set on the
// agent's process, or nil. The catalog spec holds that the two never name the
// same variable; if they ever did, the permission level wins, because an
// effort must not be able to loosen what the agent may do.
func (l Launch) Env(agent Agent) map[string]string {
	m := launchCatalog[agent.CatalogID()]
	permission, effort := m.permission[l.Permission].env, l.effortLevel(m).env
	env := make(map[string]string, len(permission)+len(effort)+1)
	for name, value := range effort {
		env[name] = value
	}
	for name, value := range permission {
		env[name] = value
	}
	for name, value := range l.briefingFor(agent, env).env {
		env[name] = value
	}
	if len(env) == 0 {
		return nil
	}
	return env
}

// PromptWithFiles is the first task followed by the paths of the files
// attached to it, a blank line after the task and one path to a line: the
// agent reads them as it reads paths pasted into its prompt. With no paths it
// is the task unchanged.
func PromptWithFiles(prompt string, paths []string) string {
	if len(paths) == 0 {
		return prompt
	}
	list := strings.Join(paths, "\n")
	if prompt == "" {
		return list
	}
	return prompt + "\n\n" + list
}

// statusLineSettings is the settings Claude Code takes on its command line
// for the status line: they outrank the person's own, which the runner's
// `statusline` runs in turn, so the terminal shows what it always did.
func statusLineSettings(command string) string {
	encoded, _ := json.Marshal(map[string]any{
		"statusLine": map[string]string{"type": "command", "command": command},
	})
	return string(encoded)
}
