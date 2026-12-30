package domain

import (
	"slices"
	"strconv"
	"strings"
)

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
