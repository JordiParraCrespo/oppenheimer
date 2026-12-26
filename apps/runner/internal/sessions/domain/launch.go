package domain

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"slices"
	"sort"
	"strconv"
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

// AgentServer is where an agent's local API listens and the password it
// asks for. The port is on 127.0.0.1 only, and the password is the session's
// own, so another account on the host cannot drive the agent through it.
type AgentServer struct {
	Port     int    `json:"port"`
	Password string `json:"password"`
	// Since is when the session first launched, in Unix milliseconds: a
	// conversation of the agent's not touched since then is an older one in
	// the same folder, never this session's.
	Since int64 `json:"since,omitempty"`
	// Directory is where the agent runs. OpenCode keeps one store per
	// repository, so the worktrees of one repository share it, and only the
	// directory tells this session's conversations from another's.
	Directory string `json:"directory,omitempty"`
	// Conversation is the agent's conversation the session's own process was
	// last heard working in, or "" until it is. OpenCode does not take a name
	// for the one it starts, and another OpenCode in the same folder writes to
	// the same store, so this, not the newest one there, is the session's. It
	// is saved, so the chat still finds it after the runner restarts, and kept
	// across a launch, like Since.
	Conversation string `json:"conversation,omitempty"`
}

// AgentServerUser is the user name the agent's API takes with the password.
const AgentServerUser = "opencode"

// ServesConversation says whether the agent keeps its conversation behind a
// local API the runner opens for it at launch.
func (a Agent) ServesConversation() bool {
	return a == AgentOpenCode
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

// NewAgentServer mints a password for an agent's API on port, for the
// agent running in directory.
func NewAgentServer(port int, since int64, directory string) (AgentServer, error) {
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return AgentServer{}, err
	}
	return AgentServer{
		Port: port, Password: base64.RawURLEncoding.EncodeToString(raw), Since: since, Directory: directory,
	}, nil
}

// ServerEnv is the environment that hands the agent its API's credentials,
// or nil. It is the session's tmux environment, never the launch command
// line: the line is the arguments of the `runner pty` wrapper, which lives
// as long as the agent, and any account on the host can read a process's
// arguments.
func (l Launch) ServerEnv(agent Agent) map[string]string {
	if l.Server == nil || !agent.ServesConversation() {
		return nil
	}
	return map[string]string{
		"OPENCODE_SERVER_USERNAME": AgentServerUser,
		"OPENCODE_SERVER_PASSWORD": l.Server.Password,
	}
}

// launchMap is one agent's `launch` entry of the catalog
// (`packages/shared/src/agents/catalog.ts`): argument *vectors* per choice, so
// the runner concatenates and never parses, and a value needing quoting cannot
// become a second word. The table itself is `launch_catalog.gen.go`, written
// from the catalog by `packages/shared/scripts/emit-agent-catalog.cjs` in
// `pnpm --filter @oppenheimer/shared generate` and checked against it by
// `catalog.spec.ts`, so the next catalog edit reaches this host or fails CI,
// never drifts.
type launchMap struct {
	command string
	// configDirEnv is the variable that moves the agent's whole home, its
	// login included, to another directory (`CLAUDE_CONFIG_DIR`,
	// `CODEX_HOME`); "" for an agent with none.
	configDirEnv string
	// always is what every launch of this agent carries, before any choice:
	// how the session is run rather than what it is asked to do.
	always []string
	model  []string
	// modelFile names the settings file of the agent's own the model goes
	// in, for an agent with no flag for one: `zcode`. ModelSetting reads it.
	modelFile string
	// defaultModel is the model a launch that names none runs, which is the
	// one whose effort levels apply.
	defaultModel string
	permission   map[string]launchLevel
	// effort is how this agent spells any level: argv and environment with
	// `<effort>` and `<model>` replaced inside each word. effortLevels says
	// which levels each model offers, and a level outside its model's list is
	// never spelled; effortUnset is the level that is the CLI left alone.
	effort       launchLevel
	effortUnset  string
	effortLevels map[string][]string
	prompt       []string
	// taskIsNote says the first task is a note for whoever reads the session
	// (the blank terminal's), not something the agent reads.
	taskIsNote bool
	// How the agent's own conversation is named at launch and reopened
	// afterwards. These CLIs keep the transcript themselves, so what a resume
	// needs is a name both sides agree on: the session's id, pinned here.
	conversationCreate []string
	conversationResume []string
	// The resume form is a subcommand, so it leads the argv instead of
	// following it.
	conversationResumeLeads bool
	// conversationReopen reopens, on a restart, the conversation the runner
	// heard the agent's process work in (AgentServer.Conversation), or the
	// session's own once the agent has written it (Launch.Saved), for an
	// agent whose resume names none.
	conversationReopen []string
	// How a cloud session is continued here, `<teleport>` its id, and how
	// the conversation that left is reopened. Neither names a conversation.
	teleportStart  []string
	teleportResume []string
	// remote starts the agent's conversation in its vendor's cloud for a
	// cloud session (RemoteStartArgs), `<project>` the remote project's name.
	remote []string
}

// launchLevel is one permission or effort level: the argv appended to the
// command and the environment set on the agent's process. The two are one
// value because together they are the level — an OpenCode Ask is all
// environment, and without it OpenCode allows everything — so nothing here can
// emit one half.
type launchLevel struct {
	argv []string
	env  map[string]string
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

// Args turns the launch into the argument vector appended to the agent's
// command. A choice the catalog has no entry for is **dropped**, never a
// reason to refuse the session: a thinking budget is not worth a failed launch,
// and the console has already hidden a control the catalog declares nothing
// for. The prompt is always last.
func (l Launch) Args(agent Agent) []string {
	m, ok := launchCatalog[agent.CatalogID()]
	if !ok {
		return nil
	}
	args := append([]string(nil), m.always...)
	if l.StatusLine != "" && agent == AgentClaude {
		args = append(args, "--settings", statusLineSettings(l.StatusLine))
	}
	if l.RemoteControl != "" && agent == AgentClaude {
		// The name is always given: `--remote-control` takes an optional
		// one, and with none it would take the next word, the first task.
		args = append(args, "--remote-control", l.RemoteControl)
	}
	if l.Server != nil && agent.ServesConversation() {
		args = append(args, "--port", strconv.Itoa(l.Server.Port), "--hostname", "127.0.0.1")
	}
	args = append(args, l.briefingFor(agent, nil).args...)
	if l.Model != "" && m.model != nil {
		args = append(args, substitute(m.model, "<model>", l.Model)...)
	}
	args = append(args, m.permission[l.Permission].argv...)
	args = append(args, l.effortLevel(m).argv...)
	open := l.conversation(m)
	if open.leads {
		return append(open.argv, args...)
	}
	args = append(args, open.argv...)
	if open.prompt && l.Prompt != "" && m.prompt != nil {
		args = append(args, substituteWithin(m.prompt, "<prompt>", l.Prompt)...)
	}
	return args
}

// CloudArgs is the part of the launch a start in the agent's cloud carries
// (`claude --cloud`): the model, the permission level and the effort level, as
// the catalog spells each for a launch on the host. Nothing of how the host
// runs the agent (a status line, a briefing, a conversation) goes to a session
// that runs elsewhere.
//
// Only "auto" is sent. "Ask" is what a launch naming no level arrives as too,
// and a cloud start that named none has always run at the cloud's own default,
// where the person answers its questions anyway. "Full" is never sent: Claude
// Code refuses to create a cloud session that bypasses permissions ("a cloud
// session cannot bypass permissions"), so sending it would fail a start that
// ran at the cloud's default before. A choice the catalog does not spell is
// dropped, as on the host.
func (l Launch) CloudArgs(agent Agent) []string {
	m, ok := launchCatalog[agent.CatalogID()]
	if !ok {
		return nil
	}
	var args []string
	if l.Model != "" && m.model != nil {
		args = append(args, substitute(m.model, "<model>", l.Model)...)
	}
	if l.Permission == "auto" {
		args = append(args, m.permission[l.Permission].argv...)
	}
	return append(args, l.effortLevel(m).argv...)
}

// RemoteStartArgs is the argv that starts a cloud session's conversation in
// the agent's vendor cloud from this host (Antigravity's Remote Agents:
// `agy --remote-agent --project=<project>`): what CloudArgs carries but the
// permission, the catalog's remote form with project inside its word, so a
// name that starts with a dash is never read as a flag, and the first task as
// the catalog's prompt form. Nil when the catalog has no remote form for agent.
//
// No permission mode: a remote conversation always runs in the CLI's default
// mode and asks as the account's remote agent settings say, which no flag
// sets, so a mode sent would claim a safeguard that is not there.
func (l Launch) RemoteStartArgs(agent Agent, project string) []string {
	m, ok := launchCatalog[agent.CatalogID()]
	if !ok || m.remote == nil || project == "" {
		return nil
	}
	local := l
	local.Permission = ""
	args := append(local.CloudArgs(agent), substituteWithin(m.remote, "<project>", project)...)
	if l.Prompt != "" && m.prompt != nil {
		args = append(args, substituteWithin(m.prompt, "<prompt>", l.Prompt)...)
	}
	return args
}

// conversationArgs is how a launch opens the agent's conversation: the
// vector that follows the flags every launch carries (or leads them, for a
// subcommand), and whether the first task rides after it.
type conversationArgs struct {
	argv   []string
	leads  bool
	prompt bool
}

// Saving is whether the agent has written a conversation down, as the
// runner found it at a restart (Launch.Saved).
type Saving uint8

const (
	// SavingUnknown: the runner does not look for this agent's
	// conversations that way.
	SavingUnknown Saving = iota
	// Saved: the agent has written the conversation down.
	Saved
	// NotSaved: the runner looked, and the agent has not written it yet.
	NotSaved
)

// conversation picks which of the catalog's vector sets this launch opens
// its conversation with. A choice the catalog has no vector for falls to the
// next, down to a fresh conversation with the first task.
func (l Launch) conversation(m launchMap) conversationArgs {
	switch {
	// Continuing a cloud session: its conversation has a name of its own and
	// already holds the task, so neither the session's id nor a prompt is
	// sent; a restart reopens what the teleport left.
	case l.Teleport != "" && m.teleportStart != nil && l.Resume:
		return conversationArgs{argv: m.teleportResume}
	case l.Teleport != "" && m.teleportStart != nil:
		return conversationArgs{argv: substitute(m.teleportStart, "<teleport>", l.Teleport)}
	// Reopening the conversation, and then there is no first task to send: the
	// conversation already holds it, and sending it again would ask for the
	// same work twice.
	//
	// An agent that names its own conversation is reopened without an id:
	// Codex and OpenCode both scope "the last one" to the directory they were
	// started in, and a session's worktree is its own and never reused, so
	// that is this session's conversation. Only a resume that asks for an id
	// needs one.
	//
	// Except in a folder shared with another of the same agent (a direct
	// session's): there "the last one" may be the other's, so a conversation
	// the runner heard this session's agent work in is reopened by its id.
	case l.Resume && m.conversationReopen != nil && l.Server != nil && l.Server.Conversation != "":
		return conversationArgs{argv: substitute(m.conversationReopen, "<conversation>", l.Server.Conversation)}
	// The same, for an agent with no API to hear it through: the session's
	// own conversation, once the agent has written it, since a folder another
	// of the same agent shares makes "the last one" possibly the other's.
	case l.Resume && m.conversationReopen != nil && l.Server == nil && l.Saved == Saved && l.Conversation != "":
		return conversationArgs{argv: substitute(m.conversationReopen, "<conversation>", l.Conversation)}
	// Before the agent wrote it, the by-id form finds nothing (Qwen's exits)
	// and "the last one here" may be another's, so the conversation is
	// created again under the session's id; the agent refuses an id only
	// once it is written. Without the first task, as any resume: a runner
	// that finds nothing written cannot tell that nothing was done (Qwen
	// with its chat recording off writes nothing), and the task again would
	// ask for the same work twice.
	case l.Resume && m.conversationReopen != nil && l.Server == nil && l.Saved == NotSaved &&
		l.Conversation != "" && m.conversationCreate != nil:
		return conversationArgs{argv: substitute(m.conversationCreate, "<conversation>", l.Conversation)}
	case l.Resume && m.conversationResume != nil && (l.Conversation != "" || !namesConversation(m.conversationResume)):
		return conversationArgs{
			argv:  substitute(m.conversationResume, "<conversation>", l.Conversation),
			leads: m.conversationResumeLeads,
		}
	// Naming it, on a create. Never on a resume: an agent that can be told an
	// id but not reopen one would be handed an id that already exists, which
	// its CLI refuses — so such an agent restarts the way it always did, with
	// a fresh conversation and the first task sent again.
	case !l.Resume && l.Conversation != "" && m.conversationCreate != nil:
		return conversationArgs{
			argv:   substitute(m.conversationCreate, "<conversation>", l.Conversation),
			prompt: true,
		}
	default:
		return conversationArgs{prompt: true}
	}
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

// effortLevel is the chosen effort level, spelled for the model this launch
// runs, or the zero level when there is nothing to send: a level the model
// does not offer, the level that is the CLI left alone, or an effort saved
// before it was a level (EffortIsLevel). The model's id is spliced in only
// once the catalog lists it, so it is catalog data and never a caller's.
func (l Launch) effortLevel(m launchMap) launchLevel {
	model := l.Model
	if model == "" {
		model = m.defaultModel
	}
	if !l.EffortIsLevel || l.Effort == m.effortUnset || !slices.Contains(m.effortLevels[model], l.Effort) {
		return launchLevel{}
	}
	fill := strings.NewReplacer("<effort>", l.Effort, "<model>", model)
	level := launchLevel{argv: make([]string, len(m.effort.argv))}
	for i, word := range m.effort.argv {
		level.argv[i] = fill.Replace(word)
	}
	if len(m.effort.env) > 0 {
		level.env = make(map[string]string, len(m.effort.env))
		for name, value := range m.effort.env {
			level.env[name] = fill.Replace(value)
		}
	}
	return level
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

// namesConversation reports whether a form asks for the conversation's id.
// A form that does not is reopened by the directory it is started in.
func namesConversation(vector []string) bool {
	for _, word := range vector {
		if word == "<conversation>" {
			return true
		}
	}
	return false
}

// substituteWithin is substitute for a placeholder that may stand inside a
// word, as the value a flag carries after its `=` (Qwen Code's
// `--prompt-interactive=<prompt>`, since a value of its own that starts with
// `-` is read as a flag). The value is spliced in once and never read again,
// so a value holding the placeholder's own text stays as it was.
func substituteWithin(vector []string, placeholder, value string) []string {
	out := make([]string, len(vector))
	for i, word := range vector {
		out[i] = strings.ReplaceAll(word, placeholder, value)
	}
	return out
}

func substitute(vector []string, placeholder, value string) []string {
	out := make([]string, len(vector))
	for i, word := range vector {
		if word == placeholder {
			out[i] = value
		} else {
			out[i] = word
		}
	}
	return out
}

// CommandLine is the one string tmux runs in window 0: the level's
// environment, the agent's command and the launch argv, each word quoted for a
// POSIX shell so a prompt with spaces, quotes or a `$` stays one argument.
// Empty when there is nothing to launch — the blank terminal, whose command is
// empty, or an agent the catalog has no row for — and tmux starts the login
// shell.
//
// Environment is spelled `env NAME=value …`: env(1) rather than a shell
// assignment, because tmux hands the line to the user's own shell and not
// every shell spells assignments the POSIX way, and on the command line rather
// than in the tmux session's environment, so only window 0 gets it and a
// shell tab opened beside the agent does not.
//
// Wrap leads the line, so the wrapper is the pane's process and the agent,
// its environment included, runs under it.
func (l Launch) CommandLine(agent Agent) string {
	command := agent.Command()
	if command == "" {
		return ""
	}
	words := append([]string(nil), l.Wrap...)
	if env := l.Env(agent); len(env) > 0 {
		names := make([]string, 0, len(env))
		for name := range env {
			names = append(names, name)
		}
		sort.Strings(names)
		words = append(words, "env")
		for _, name := range names {
			words = append(words, name+"="+env[name])
		}
	}
	words = append(words, command)
	words = append(words, l.Args(agent)...)
	quoted := make([]string, len(words))
	for i, word := range words {
		quoted[i] = shellQuote(word)
	}
	return strings.Join(quoted, " ")
}

// MissingAgentCommandLine is what a window runs in place of line when the
// agent's executable, command, is not on this host. Launched as it is, the
// pane would exit at once and take the whole session with it. Instead the
// window says the agent is missing and how to install it (install, the
// command to run, or "" when the runner installs nothing for it) from the
// terminal beside it, then waits: once ready, the runner's own answer, says
// the agent is there and nothing is installing or updating it, line runs,
// with everything the launch carried, the first task included. ready prints
// where the agent is, which goes first on PATH: the person's shell may have
// found it where the runner's PATH does not reach. With no ready, the window
// asks sh, which cannot tell an install still being written from a finished
// one.
//
// started, when given, is a file the window writes the moment it stops
// dropping what is typed, just before line runs: the runner reads it as the
// handoff, since the agent on PATH alone does not mean the window has
// started it (it may still wait on an install's lock, or on its next look).
//
// The window never runs a shell itself. Prompts, a bot's messages and a
// child's report are typed into the agent's window; a shell there would run
// them as commands, outside the agent's permission mode. While it waits, the
// window reads and drops whatever is typed, unechoed and byte by byte, so
// nothing sent meanwhile reaches the agent later as a stale task; the
// terminal's settings are put back before the agent starts. Ctrl-C ends a
// wait, not the window: the trap is a handler, not an ignore, so the agent
// does not inherit it, and the reader runs in the background, where sh
// ignores the interrupt.
//
// tmux hands the result to the person's own shell, which may not be POSIX:
// fish reads `\'` inside single quotes as an escape, so line, already quoted
// for sh, cannot be quoted a second time. The script is sh's, sent as base64
// down a pipe, which every shell spells the same way and which leaves no
// quote for any of them to read. The pipe is sh's stdin, so the agent takes
// its own from the terminal.
func MissingAgentCommandLine(command, install string, ready []string, line, started string) string {
	how := "Install it from the terminal beside this one, the way its own documentation says."
	if install != "" {
		how = "Install it from the terminal beside this one: " + install
	}
	notice := []string{
		"",
		"`" + command + "` is not installed on this host.",
		how,
		"This window starts it as soon as it is installed.",
		"",
	}
	quoted := make([]string, len(notice))
	for i, text := range notice {
		quoted[i] = shellQuote(text)
	}
	ask := "command -v " + shellQuote(command)
	if len(ready) > 0 {
		words := make([]string, len(ready))
		for i, word := range ready {
			words[i] = shellQuote(word)
		}
		ask = strings.Join(words, " ")
	}
	handoff := ""
	if started != "" {
		handoff = ": >" + shellQuote(started) + " 2>/dev/null\n"
	}
	script := "trap true INT\n" +
		"printf '%s\\n' " + strings.Join(quoted, " ") + "\n" +
		"saved=$(stty -g </dev/tty 2>/dev/null)\n" +
		"stty -echo -icanon min 1 </dev/tty 2>/dev/null\n" +
		"cat </dev/tty >/dev/null &\n" +
		"drop=$!\n" +
		"until found=$(" + ask + " 2>/dev/null) && [ -n \"$found\" ]; do sleep 2; done\n" +
		"kill \"$drop\" 2>/dev/null\n" +
		`[ -n "$saved" ] && stty "$saved" </dev/tty 2>/dev/null` + "\n" +
		`PATH="${found%/*}:$PATH"` + "\n" +
		handoff +
		"exec " + line + " </dev/tty\n"
	return "echo " + base64.StdEncoding.EncodeToString([]byte(script)) + " | base64 --decode | sh"
}

// shellQuote single-quotes a word for sh. The only character a single-quoted
// word cannot contain is the quote itself, so each one closes the quote,
// adds an escaped quote and reopens it.
func shellQuote(word string) string {
	if word == "" {
		return "''"
	}
	safe := true
	for _, r := range word {
		letter := r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z'
		digit := r >= '0' && r <= '9'
		if !letter && !digit && !strings.ContainsRune("-_./=:@,+", r) {
			safe = false
			break
		}
	}
	if safe {
		return word
	}
	return "'" + strings.ReplaceAll(word, "'", `'\''`) + "'"
}
