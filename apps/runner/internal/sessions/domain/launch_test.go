package domain

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestLaunchArgsMirrorTheCatalog(t *testing.T) {
	// A level is the CLI's own name for it, passed through as that name.
	got := Launch{Model: "claude-fable-5-1", Permission: "auto", Effort: "xhigh", EffortIsLevel: true, Prompt: "fix the picker"}.Args(AgentClaude)
	want := []string{"--model", "claude-fable-5-1", "--permission-mode", "auto", "--effort", "xhigh", "fix the picker"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("claude argv = %q, want %q", got, want)
	}
	// No model is the default model, whose levels go to `ultra`.
	got = Launch{Permission: "full", Effort: "ultra", EffortIsLevel: true}.Args(AgentCodex)
	want = []string{
		"--no-daemon",
		"--dangerously-bypass-approvals-and-sandbox",
		"-c",
		"model_reasoning_effort=ultra",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("codex argv = %q, want %q", got, want)
	}
	got = Launch{Model: "grok-4.7", Permission: "ask", Effort: "xhigh", EffortIsLevel: true, Prompt: "fix the picker"}.Args(AgentGrok)
	want = []string{"--model", "grok-4.7", "--permission-mode", "default", "--reasoning-effort", "xhigh", "fix the picker"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("grok argv = %q, want %q", got, want)
	}
	// omp's default approval mode is `yolo`, so Ask is sent, never left out.
	got = Launch{Model: "anthropic/claude-opus-5-5", Permission: "ask", Effort: "max", EffortIsLevel: true, Prompt: "fix the picker"}.Args(AgentOmp)
	want = []string{"--model", "anthropic/claude-opus-5-5", "--approval-mode", "always-ask", "--thinking", "max", "fix the picker"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("omp argv = %q, want %q", got, want)
	}
	// agy starts in `auto` where the account has it, so Ask is sent; it takes
	// no positional prompt, so the task rides on `--prompt-interactive`.
	got = Launch{Model: "gemini-4-neon", Permission: "ask", Effort: "xhigh", EffortIsLevel: true, Prompt: "fix the picker"}.Args(AgentAntigravity)
	want = []string{"--model", "gemini-4-neon", "--mode", "default", "--effort", "xhigh", "--prompt-interactive", "fix the picker"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("antigravity argv = %q, want %q", got, want)
	}
	// Auto is agy's own `auto` mode, never `accept-edits`, which asks before
	// every command and is what an Auto session came up in.
	got = Launch{Model: "gemini-4-neon", Permission: "auto"}.Args(AgentAntigravity)
	want = []string{"--model", "gemini-4-neon", "--mode", "auto"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("antigravity auto argv = %q, want %q", got, want)
	}
	// fx's own default is `auto`, and a mode saved in its settings would
	// otherwise win, so every level is sent; Full access is `full-access`.
	got = Launch{Model: "spacexai/grok-4.7", Permission: "full", Effort: "xhigh", EffortIsLevel: true, Prompt: "fix the picker"}.Args(AgentFx)
	want = []string{"--provider", "gateway", "--model", "spacexai/grok-4.7", "--permission-mode", "full-access", "--effort", "xhigh", "fix the picker"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("fx argv = %q, want %q", got, want)
	}
	// An open-weight row offers no effort, so none is sent for it.
	got = Launch{Model: "moonshotai/kimi-k3", Permission: "auto", Effort: "high", EffortIsLevel: true}.Args(AgentFx)
	want = []string{"--provider", "gateway", "--model", "moonshotai/kimi-k3", "--permission-mode", "auto"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("fx argv = %q, want %q", got, want)
	}
}

// Pi has no approvals: a permission level that reaches the runner anyway
// becomes no flag at all, rather than one pi would refuse to start on. Its
// thinking levels stop at `xhigh`, so omp's `max` is dropped for it.
// ZCode's TUI reads a positional as a subcommand and has no `--model`, so a
// first task or a model that reaches the runner must add nothing to argv, or
// `zcode` exits on an unknown command. Its permission is `--mode`, and a
// restart sends no `--continue`, which exits when ZCode saved nothing yet.
func TestZCodeTakesItsModeAndNeitherATaskNorAModel(t *testing.T) {
	got := Launch{Model: "GLM-5.3", Effort: "high", EffortIsLevel: true, Permission: "ask", Prompt: "fix the picker"}.Args(AgentZCode)
	want := []string{"--mode", "build"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("zcode argv = %q, want %q", got, want)
	}
	got = Launch{Permission: "full", Prompt: "fix the picker", Resume: true}.Args(AgentZCode)
	want = []string{"--mode", "yolo"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("reopened zcode argv = %q, want %q", got, want)
	}
}

// ZCode's model goes in its settings file instead (ModelSetting): the
// catalog's ids only, so a caller's string never reaches the file, with the
// level kept only when the model offers it, and nothing for a launch that
// named no model, whose host keeps the model it had.
func TestZCodesModelIsASettingForItsListedModelsOnly(t *testing.T) {
	got, ok := Launch{Model: "GLM-5.3", Effort: "low", EffortIsLevel: true}.ModelSetting(AgentZCode)
	want := ModelSetting{File: "zcode", Model: "GLM-5.3", Level: "low", Levels: []string{"low", "high", "max"}}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("setting = %+v %v, want %+v", got, ok, want)
	}
	if got, _ := (Launch{Model: "GLM-5.2", Effort: "low", EffortIsLevel: true}).ModelSetting(AgentZCode); got.Level != "" {
		t.Fatalf("GLM-5.2 offers no low, got level %q", got.Level)
	}
	for _, launch := range []Launch{{}, {Model: "GLM-9-made-up"}} {
		if _, ok := launch.ModelSetting(AgentZCode); ok {
			t.Fatalf("%+v wrote a setting", launch)
		}
	}
	if _, ok := (Launch{Model: "claude-opus-5-5"}).ModelSetting(AgentClaude); ok {
		t.Fatal("Claude Code takes its model on argv")
	}
}

func TestPiTakesNoPermissionAndItsOwnThinkingLevels(t *testing.T) {
	got := Launch{Model: "anthropic/claude-opus-5-5", Permission: "full", Effort: "xhigh", EffortIsLevel: true, Prompt: "go"}.Args(AgentPi)
	want := []string{"--model", "anthropic/claude-opus-5-5", "--thinking", "xhigh", "go"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("pi argv = %q, want %q", got, want)
	}
	if got := (Launch{Model: "anthropic/claude-opus-5-5", Effort: "max", EffortIsLevel: true}).Args(AgentPi); len(got) != 2 {
		t.Fatalf("pi has no max, want only the model, got %q", got)
	}
}

// The levels are the model's, so a level one model has and another lacks is
// sent for the first and dropped for the second — never passed to a CLI that
// would refuse it or forward it to an API that would.
func TestEffortIsTheModelsOwn(t *testing.T) {
	// Codex always carries `--no-daemon`, so "only the model" is three words.
	if got := (Launch{Model: "gpt-5.6-luna", Effort: "ultra", EffortIsLevel: true}).Args(AgentCodex); len(got) != 3 {
		t.Fatalf("luna has no ultra, want only the model, got %q", got)
	}
	if got := (Launch{Model: "claude-haiku-4-5", Effort: "high", EffortIsLevel: true}).Args(AgentClaude); len(got) != 2 {
		t.Fatalf("haiku takes no effort, want only the model, got %q", got)
	}
	if got := (Launch{Model: "an-unlisted-model", Effort: "high", EffortIsLevel: true}).Args(AgentClaude); len(got) != 2 {
		t.Fatalf("an unlisted model's levels are unknown, want only the model, got %q", got)
	}
}

// OpenCode takes a level as the model's variant, in configuration; it lands
// beside the permission block, and a level that is the model left alone sets
// nothing.
func TestOpenCodeEffortIsTheVariantInConfiguration(t *testing.T) {
	launch := Launch{Model: "anthropic/claude-opus-5-5", Permission: "ask", Effort: "xhigh", EffortIsLevel: true, Prompt: "go"}
	env := launch.Env(AgentOpenCode)
	if want := `{"agent":{"build":{"model":"anthropic/claude-opus-5-5","variant":"xhigh"}}}`; env["OPENCODE_CONFIG_CONTENT"] != want {
		t.Fatalf("OPENCODE_CONFIG_CONTENT = %q, want %q", env["OPENCODE_CONFIG_CONTENT"], want)
	}
	if !strings.HasPrefix(env["OPENCODE_PERMISSION"], `{"edit":"ask"`) {
		t.Fatalf("the effort displaced the permission block: %v", env)
	}
	if got := launch.Args(AgentOpenCode); !reflect.DeepEqual(got, []string{"--model", "anthropic/claude-opus-5-5", "--prompt", "go"}) {
		t.Fatalf("argv = %q, want no effort in it", got)
	}
	off := Launch{Model: "anthropic/claude-haiku-5-5", Permission: "full", Effort: "none", EffortIsLevel: true}
	if env := off.Env(AgentOpenCode); len(env) != 0 {
		t.Fatalf("haiku with thinking off sets nothing, got %v", env)
	}
}

// OpenCode is launched serving its API on the session's loopback port, with
// the session's password, so the chat can read its conversation and nobody
// else can drive it; no other agent is given either. Regression: an API on
// every interface, one with no password, or a password in a process's
// arguments.
func TestOpenCodeServesItsConversationOnTheSessionsPort(t *testing.T) {
	launch := Launch{Permission: "full", Server: &AgentServer{Port: 41234, Password: "pw"}}
	if got, want := launch.Args(AgentOpenCode), []string{"--port", "41234", "--hostname", "127.0.0.1", "--auto"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("argv = %q, want %q", got, want)
	}
	// The credentials are the terminal's environment, never the command line,
	// which is the long-lived `runner pty` wrapper's argv.
	if line := launch.CommandLine(AgentOpenCode); strings.Contains(line, "pw") {
		t.Fatalf("command line = %q, want no password in it", line)
	}
	env := launch.ServerEnv(AgentOpenCode)
	if env["OPENCODE_SERVER_PASSWORD"] != "pw" || env["OPENCODE_SERVER_USERNAME"] != AgentServerUser {
		t.Fatalf("server env = %v, want the session's credentials", env)
	}
	if got := launch.Args(AgentClaude); slices.Contains(got, "--port") {
		t.Fatalf("claude argv = %q, want no server", got)
	}
	if env := launch.ServerEnv(AgentClaude); env != nil {
		t.Fatalf("claude server env = %v, want none", env)
	}
	if got := (Launch{Resume: true, Server: &AgentServer{Port: 41234, Password: "pw"}}).Args(AgentOpenCode); !slices.Contains(got, "--continue") || !slices.Contains(got, "--port") {
		t.Fatalf("resumed argv = %q, want the conversation continued on the port", got)
	}
}

func TestGrokStartsInteractiveWithTheTaskAsItsPositional(t *testing.T) {
	// `grok -p` is single-turn and exits; the task is the trailing positional
	// so the person gets the TUI with the task already in it.
	line := Launch{Model: "grok-4.6", Permission: "full", Prompt: "go"}.CommandLine(AgentGrok)
	if want := "grok --model grok-4.6 --permission-mode bypassPermissions go"; line != want {
		t.Fatalf("command line = %s, want %s", line, want)
	}
	if env := (Launch{Permission: "ask"}).Env(AgentGrok); env != nil {
		t.Fatalf("grok's approvals are a flag, want no environment, got %v", env)
	}
}

func TestQwenStartsInteractiveWithItsTaskInsideItsFlag(t *testing.T) {
	// A positional is Qwen's one-shot run, so the task is the value of
	// `--prompt-interactive`, last. Ask is sent, not left to Qwen's own
	// `auto`; an effort adds nothing, since Qwen takes none on its command
	// line.
	id := "8b4c5d6e-0000-4000-8000-000000000001"
	got := Launch{Model: "qwen3.8-max", Permission: "ask", Effort: "high", EffortIsLevel: true, Conversation: id, Prompt: "fix it"}.Args(AgentQwen)
	want := []string{"--model", "qwen3.8-max", "--approval-mode", "default", "--session-id", id, "--prompt-interactive=fix it"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("argv = %q, want %q", got, want)
	}
	// A restart reopens this folder's newest conversation, with no id (one
	// with nothing said yet would make `--resume <id>` exit) and no task.
	got = Launch{Model: "qwen3.8-max", Permission: "full", Conversation: id, Resume: true, Prompt: "fix it"}.Args(AgentQwen)
	if want := []string{"--model", "qwen3.8-max", "--approval-mode", "yolo", "--continue"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("restart argv = %q, want %q", got, want)
	}
}

func TestARestartReopensQwensConversationByIDOnceItIsSaved(t *testing.T) {
	// Once Qwen has written the session's conversation, a restart names it:
	// in a folder another Qwen shares, `--continue` may open the other's.
	// Before that, `--resume <id>` would exit, and `--continue` may open the
	// other's too, so it is created again under its id; never with the task,
	// which with chat recording off may have run already.
	// Regression: a folder session restarted before its first message that
	// continued another Qwen's conversation.
	id := "8b4c5d6e-0000-4000-8000-000000000001"
	saved := Launch{Permission: "ask", Conversation: id, Resume: true, Saved: Saved, Prompt: "fix it"}.Args(AgentQwen)
	if want := []string{"--approval-mode", "default", "--resume", id}; !reflect.DeepEqual(saved, want) {
		t.Fatalf("saved restart argv = %q, want %q", saved, want)
	}
	fresh := Launch{Permission: "ask", Conversation: id, Resume: true, Saved: NotSaved, Prompt: "fix it"}.Args(AgentQwen)
	if want := []string{"--approval-mode", "default", "--session-id", id}; !reflect.DeepEqual(fresh, want) {
		t.Fatalf("unsaved restart argv = %q, want %q", fresh, want)
	}
	// Not looked for: the folder's last one, as before the runner looked.
	unknown := Launch{Permission: "ask", Conversation: id, Resume: true, Prompt: "fix it"}.Args(AgentQwen)
	if want := []string{"--approval-mode", "default", "--continue"}; !reflect.DeepEqual(unknown, want) {
		t.Fatalf("unlooked restart argv = %q, want %q", unknown, want)
	}
	// A create never reopens, saved or not.
	created := Launch{Permission: "ask", Conversation: id, Saved: Saved, Prompt: "fix it"}.Args(AgentQwen)
	if want := []string{"--approval-mode", "default", "--session-id", id, "--prompt-interactive=fix it"}; !reflect.DeepEqual(created, want) {
		t.Fatalf("create argv = %q, want %q", created, want)
	}
}

func TestATaskThatStartsWithADashStaysQwensTask(t *testing.T) {
	// `qwen --prompt-interactive "-v"` printed Qwen's version and exited: a
	// value of its own that starts with `-` is a flag to its parser. In the
	// flag's word, it is the task, whatever it holds.
	got := Launch{Prompt: "-v run it, then <prompt>"}.Args(AgentQwen)
	if want := []string{"--prompt-interactive=-v run it, then <prompt>"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("argv = %q, want %q", got, want)
	}
	if line := (Launch{Prompt: "-v it's"}).CommandLine(AgentQwen); line != `qwen '--prompt-interactive=-v it'\''s'` {
		t.Fatalf("command line = %s", line)
	}
	// An agent whose task is a word of its own still gets it as one.
	if got := (Launch{Prompt: "-v"}).Args(AgentGrok); !reflect.DeepEqual(got, []string{"-v"}) {
		t.Fatalf("grok argv = %q", got)
	}
}

func TestLaunchDropsWhatTheCatalogHasNoEntryFor(t *testing.T) {
	got := Launch{Permission: "sometimes", Effort: "ultra", EffortIsLevel: true, Prompt: "go"}.Args(AgentClaude)
	if want := []string{"go"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("argv = %q, want %q", got, want)
	}
	if got := (Launch{Prompt: "go"}).Args(AgentShell); got != nil {
		t.Fatalf("a shell takes no launch, got %q", got)
	}
}

func TestCommandLineKeepsAPromptOneWord(t *testing.T) {
	line := Launch{Permission: "ask", Prompt: `it's $HOME "quoted"`}.CommandLine(AgentClaude)
	want := `claude --permission-mode manual 'it'\''s $HOME "quoted"'`
	if line != want {
		t.Fatalf("command line = %s, want %s", line, want)
	}
	if line := (Launch{}).CommandLine(AgentShell); line != "" {
		t.Fatalf("shell command line = %q, want empty", line)
	}
}

func TestPromptWithFilesListsThePathsAfterTheTask(t *testing.T) {
	if got := PromptWithFiles("look", []string{"/a.png", "/b.jpg"}); got != "look\n\n/a.png\n/b.jpg" {
		t.Fatalf("prompt = %q", got)
	}
	if got := PromptWithFiles("look", nil); got != "look" {
		t.Fatalf("prompt = %q, want the task unchanged", got)
	}
	if got := PromptWithFiles("", []string{"/a.png"}); got != "/a.png" {
		t.Fatalf("prompt = %q", got)
	}
}

func TestOpenCodeApprovalsAreEnvironmentOnWindowZero(t *testing.T) {
	line := Launch{Model: "anthropic/claude-opus-5-5", Permission: "ask", Prompt: "go"}.CommandLine(AgentOpenCode)
	want := `env 'OPENCODE_PERMISSION={"edit":"ask","bash":"ask","webfetch":"ask","websearch":"ask","codesearch":"ask"}' opencode --model anthropic/claude-opus-5-5 --prompt go`
	if line != want {
		t.Fatalf("command line = %s, want %s", line, want)
	}
	// Full access is the one flag OpenCode has, and sets no environment.
	line = Launch{Permission: "full"}.CommandLine(AgentOpenCode)
	if want := "opencode --auto"; line != want {
		t.Fatalf("command line = %s, want %s", line, want)
	}
	if env := (Launch{Permission: "ask"}).Env(AgentClaude); len(env) != 0 {
		t.Fatalf("claude takes its level as a flag, got env %q", env)
	}
}

// An OpenCode level below Full access is all environment, and OpenCode with no
// configuration allows everything. So the level must never reach the process
// as argv alone: every line built for it, first launch or restart, starts with
// the environment.
func TestAnOpenCodeLevelThatIsEnvironmentNeverStartsWithoutIt(t *testing.T) {
	for _, level := range []string{"ask", "auto"} {
		for _, launch := range []Launch{
			{Permission: level},
			{Permission: level, Model: "openai/gpt-5.6-sol", Prompt: "it's $HOME"},
		} {
			line := launch.CommandLine(AgentOpenCode)
			if !strings.HasPrefix(line, "env 'OPENCODE_PERMISSION=") {
				t.Fatalf("%s: command line %q starts OpenCode without its permission block", level, line)
			}
			if got := launch.Args(AgentOpenCode); len(got) > 0 && got[0] == "--auto" {
				t.Fatalf("%s: argv %q escalates to Full access", level, got)
			}
		}
	}
}

func TestEveryCatalogIDIsAnAgentAndBack(t *testing.T) {
	for id := range launchCatalog {
		agent, ok := AgentFromCatalogID(id)
		if !ok || !agent.Valid() || agent.CatalogID() != id {
			t.Fatalf("%s -> %q (%v) -> %q", id, agent, ok, agent.CatalogID())
		}
	}
	for agent, id := range agentCatalogIDs {
		if _, ok := launchCatalog[id]; !ok {
			t.Fatalf("%s names catalog id %q, which the generated table lacks", agent, id)
		}
	}
	if _, ok := AgentFromCatalogID("cursor"); ok {
		t.Fatal("an id outside the catalog maps onto an agent")
	}
	// An agent the runner does not know has no catalog id and nothing to
	// launch: never Claude Code by default.
	unknown := Agent("cursor")
	if unknown.Valid() || unknown.CatalogID() != "" || (Launch{Prompt: "go"}).CommandLine(unknown) != "" {
		t.Fatal("an unknown agent borrowed another agent's launch")
	}
}

// The agent's own transcript is what makes a stopped session continuable, and
// the only thing missing was a name both sides agree on. These pin that name's
// two uses: given once at launch, and given back to reopen.
func TestLaunchNamesAndReopensTheConversation(t *testing.T) {
	const id = "17a57597-65a4-4517-84e3-b4010c7b8ed9"
	agent := AgentClaude

	created := Launch{Conversation: id, Prompt: "Do the thing."}.Args(agent)
	if !containsPair(created, "--session-id", id) {
		t.Fatalf("a new session does not name its conversation: %v", created)
	}
	if !containsValue(created, "Do the thing.") {
		t.Fatalf("a new session dropped its first task: %v", created)
	}

	resumed := Launch{Conversation: id, Prompt: "Do the thing.", Resume: true}.Args(agent)
	if !containsPair(resumed, "--resume", id) {
		t.Fatalf("a resume does not reopen the conversation: %v", resumed)
	}
	// The conversation already holds the first task; sending it again would
	// ask for the same work twice.
	if containsValue(resumed, "Do the thing.") {
		t.Fatalf("a resume replayed the first task: %v", resumed)
	}
	if containsValue(resumed, "--session-id") {
		t.Fatalf("a resume tried to name a conversation that exists: %v", resumed)
	}
}

func containsPair(args []string, flag, value string) bool {
	for i := 0; i+1 < len(args); i++ {
		if args[i] == flag && args[i+1] == value {
			return true
		}
	}
	return false
}

func containsValue(args []string, value string) bool {
	for _, a := range args {
		if a == value {
			return true
		}
	}
	return false
}

// An agent the catalog gives no way to reopen a conversation restarts the way
// it always did: a fresh conversation and the first task sent again. The one
// thing it must never do is offer an id that already exists.
// A session that continues a cloud one starts with its branch and history,
// and a restart reopens what that left: replaying `--teleport` would pull the
// cloud session over the work done here, and `--resume <session id>` names a
// conversation Claude Code never created.
func TestATeleportContinuesTheCloudSessionAndARestartReopensIt(t *testing.T) {
	launch := Launch{Permission: "auto", Teleport: "session_01KpKLr7hb6j4zoBFARRi2ZM", Conversation: "8b1f4c8e-2f0a-4f43-9b51-2b8f8c0c6d11"}
	if want := []string{"--permission-mode", "auto", "--teleport", "session_01KpKLr7hb6j4zoBFARRi2ZM"}; !reflect.DeepEqual(launch.Args(AgentClaude), want) {
		t.Fatalf("argv = %q, want %q", launch.Args(AgentClaude), want)
	}
	launch.Resume = true
	if want := []string{"--permission-mode", "auto", "--continue"}; !reflect.DeepEqual(launch.Args(AgentClaude), want) {
		t.Fatalf("resumed argv = %q, want %q", launch.Args(AgentClaude), want)
	}
}

// An Antigravity session run on Remote Agents opens the remote project on
// every launch, the first task on the create only. A restart that fell to the
// agent's `--continue` would open the account's newest remote conversation,
// which may be another session's; a project name that starts with a dash
// would be read as a flag if it were a word of its own.
func TestARemoteAgentOpensItsRemoteProjectAndARestartNeverContinuesTheLast(t *testing.T) {
	launch := Launch{Permission: "auto", RemoteProject: "-payments", Prompt: "fix the picker"}
	want := []string{"--mode", "auto", "--remote-agent", "--project=-payments", "--prompt-interactive", "fix the picker"}
	if got := launch.Args(AgentAntigravity); !reflect.DeepEqual(got, want) {
		t.Fatalf("argv = %q, want %q", got, want)
	}
	launch.Resume = true
	if want := []string{"--mode", "auto", "--remote-agent", "--project=-payments"}; !reflect.DeepEqual(launch.Args(AgentAntigravity), want) {
		t.Fatalf("resumed argv = %q, want %q", launch.Args(AgentAntigravity), want)
	}
	// An agent with no remote mode runs here, as if none were asked.
	if got := (Launch{RemoteProject: "payments", Prompt: "fix"}).Args(AgentCodex); slices.Contains(got, "--remote-agent") {
		t.Fatalf("codex argv = %q, want no remote flag", got)
	}
}

func TestResumeFallsBackForAnAgentThatCannotReopen(t *testing.T) {
	const id = "17a57597-65a4-4517-84e3-b4010c7b8ed9"
	resumed := Launch{Conversation: id, Prompt: "Do the thing.", Resume: true}.Args(AgentShell)

	if containsValue(resumed, id) {
		t.Fatalf("offered a conversation id to an agent that cannot take one: %v", resumed)
	}
}

// Codex and OpenCode name their own conversations, so the control plane never
// has an id to hand them — and they do not need one: each scopes "the last
// one" to the directory it was started in, which for a session is its own
// worktree and never another's. A resume that waited for an id would never
// fire for them, and the session would come back empty beside the transcript
// it should have continued.
func TestResumeWithoutAnIDReopensByTheWorkingDirectory(t *testing.T) {
	for _, c := range []struct {
		agent Agent
		want  []string
	}{
		{AgentCodex, []string{"resume", "--last"}},
		{AgentOpenCode, []string{"--continue"}},
	} {
		resumed := Launch{Prompt: "Do the thing.", Resume: true}.Args(c.agent)
		for _, word := range c.want {
			if !containsValue(resumed, word) {
				t.Fatalf("%s did not reopen its conversation: %v", c.agent, resumed)
			}
		}
		// The conversation already holds the first task.
		if containsValue(resumed, "Do the thing.") {
			t.Fatalf("%s replayed the first task on a resume: %v", c.agent, resumed)
		}
	}
}

// A session is a terminal nobody is watching, so what makes it independent of
// the host is not a choice a caller makes: it is sent every time, on a fresh
// launch and on a resume alike. Codex refusing to share a background server of
// a different release is the case that costs a session — it stops on a modal
// nobody is there to answer.
func TestWhatEveryLaunchCarriesIsSentOnBothPaths(t *testing.T) {
	fresh := Launch{Prompt: "Do the thing."}.Args(AgentCodex)
	if !containsValue(fresh, "--no-daemon") {
		t.Fatalf("a fresh codex launch shared the host's daemon: %v", fresh)
	}
	resumed := Launch{Resume: true}.Args(AgentCodex)
	if !containsValue(resumed, "--no-daemon") {
		t.Fatalf("a resumed codex launch shared the host's daemon: %v", resumed)
	}
	// It is how the session runs, not what it is: the subcommand still leads.
	if resumed[0] != "resume" {
		t.Fatalf("resume no longer leads the argv: %v", resumed)
	}
}

// `codex resume` is a subcommand, so it has to be the first word: clap reads
// `codex --model x resume --last` as a global flag followed by a subcommand it
// no longer accepts there. Appended like a flag it would launch nothing.
func TestASubcommandResumeLeadsTheArguments(t *testing.T) {
	resumed := Launch{Model: "gpt-5.6-sol", Permission: "ask", Resume: true}.Args(AgentCodex)

	if len(resumed) < 2 || resumed[0] != "resume" || resumed[1] != "--last" {
		t.Fatalf("resume did not lead the argv: %v", resumed)
	}
	if !containsPair(resumed, "--model", "gpt-5.6-sol") {
		t.Fatalf("a leading resume dropped the rest of the launch: %v", resumed)
	}
}

// A launch saved before effort was per model holds one of the old product
// stops ("medium" was Claude Code's `--effort high`). Read as a level it would
// restart the agent at one nobody chose, so it is not sent at all.
func TestAnEffortSavedBeforeLevelsIsNotSent(t *testing.T) {
	stored := Launch{Model: "claude-opus-5-5", Effort: "medium"}
	if got := stored.Args(AgentClaude); !reflect.DeepEqual(got, []string{"--model", "claude-opus-5-5"}) {
		t.Fatalf("argv = %q, want no effort", got)
	}
	stored.EffortIsLevel = true
	if got := stored.Args(AgentClaude); !reflect.DeepEqual(got, []string{"--model", "claude-opus-5-5", "--effort", "medium"}) {
		t.Fatalf("argv = %q, want the level", got)
	}
}

// An effort must not be able to loosen what the agent may do: were the two
// ever to name the same variable, the permission level's value is the one set.
func TestThePermissionLevelWinsAnEnvironmentName(t *testing.T) {
	saved := launchCatalog["opencode"]
	defer func() { launchCatalog["opencode"] = saved }()
	clash := saved
	clash.effort = launchLevel{env: map[string]string{"OPENCODE_PERMISSION": `{"edit":"allow"}`}}
	launchCatalog["opencode"] = clash
	env := Launch{Model: "anthropic/claude-opus-5-5", Permission: "ask", Effort: "high", EffortIsLevel: true}.Env(AgentOpenCode)
	if !strings.HasPrefix(env["OPENCODE_PERMISSION"], `{"edit":"ask"`) {
		t.Fatalf("OPENCODE_PERMISSION = %q, want the permission level's", env["OPENCODE_PERMISSION"])
	}
}

func TestAClaudeSessionRunsTheRunnersStatusLineWhichIsNeverSaved(t *testing.T) {
	launch := Launch{Permission: "auto", StatusLine: "'/opt/runner' statusline", Prompt: "fix it"}
	got := launch.Args(AgentClaude)
	want := []string{
		"--settings", `{"statusLine":{"command":"'/opt/runner' statusline","type":"command"}}`,
		"--permission-mode", "auto", "fix it",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("claude argv = %q, want %q", got, want)
	}
	// Another agent has no such setting; the command is this host's, so a
	// saved launch never carries it to the next binary.
	if args := launch.Args(AgentCodex); slices.Contains(args, "--settings") {
		t.Fatalf("codex argv = %q", args)
	}
	saved, err := json.Marshal(launch)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(saved), "statusline") {
		t.Fatalf("saved launch = %s", saved)
	}
}

// Remote Control is Claude Code's own and is always given a name: the flag
// takes an optional one, so with none it would take the first task as the
// session's name and start Claude Code with no task. The regression: a
// switched-on host losing every session's first task, or handing the flag
// to an agent that refuses it; a saved launch carrying it past a switch-off.
func TestRemoteControlIsNamedAheadOfTheTaskAndOnlyForClaude(t *testing.T) {
	launch := Launch{Permission: "auto", RemoteControl: "Fix the login page", Prompt: "fix it"}
	got := launch.Args(AgentClaude)
	want := []string{"--remote-control", "Fix the login page", "--permission-mode", "auto", "fix it"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("claude argv = %q, want %q", got, want)
	}
	if args := launch.Args(AgentCodex); slices.Contains(args, "--remote-control") {
		t.Fatalf("codex argv = %q", args)
	}
	saved, err := json.Marshal(launch)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(saved), "Fix the login page") {
		t.Fatalf("saved launch = %s", saved)
	}
}

// Which agent may join a session in another window without taking its
// conversation over: any other kind; a second copy of its own only when the
// session is found by its conversation's id. The regression: a second Codex,
// or a second Claude in a teleported session, becoming the session's chat
// and what its restart reopens; a second Qwen, whose conversation reads as
// the one the session's moved to.
func TestTakesSecond(t *testing.T) {
	claude := Session{Agent: AgentClaude}
	teleported := Session{Agent: AgentClaude, Launch: Launch{Teleport: "session_01ABCDEFGHIJKLMNOPQRSTUV"}}
	codex := Session{Agent: AgentCodex}
	qwen := Session{Agent: AgentQwen}
	for _, c := range []struct {
		session Session
		agent   Agent
		want    bool
	}{
		{claude, AgentClaude, true},
		{claude, AgentCodex, true},
		{teleported, AgentClaude, false},
		{teleported, AgentCodex, true},
		{codex, AgentCodex, false},
		{codex, AgentClaude, true},
		{qwen, AgentQwen, false},
		{qwen, AgentClaude, true},
	} {
		if got := c.session.TakesSecond(c.agent); got != c.want {
			t.Errorf("%s session, %s: TakesSecond = %v, want %v", c.session.Agent, c.agent, got, c.want)
		}
	}
}

// A command that starts an agent with a task offers only the agents it would
// start: Muse's help once listed it while DropsTask refused it. The blank
// terminal stays, since its task is a note for the person.
func TestAgentsOfferedWithATaskAreTheOnesItReaches(t *testing.T) {
	withTask := AgentNames(true)
	for _, dropped := range []Agent{AgentZCode, AgentMuse} {
		if slices.Contains(withTask, string(dropped)) {
			t.Errorf("AgentNames(true) offers %s, which takes no first task", dropped)
		}
	}
	for _, kept := range []Agent{AgentClaude, AgentHermes, AgentShell} {
		if !slices.Contains(withTask, string(kept)) {
			t.Errorf("AgentNames(true) leaves out %s, which takes a task", kept)
		}
	}
	if all := AgentNames(false); len(all) != len(agentCatalogIDs) {
		t.Errorf("AgentNames(false) has %d agents, the runner knows %d", len(all), len(agentCatalogIDs))
	}
}

// A cloud start carries the foot row's choices and nothing of how the host
// runs an agent; "ask", which is also what a launch naming no level reads as,
// leaves the cloud at its own default, and so does "full", which Claude Code
// refuses for a cloud session. Regression: the choices never reached
// `claude --cloud`, so a cloud session ran at the defaults whatever was picked;
// and a remembered Full access must not fail every cloud start.
func TestCloudArgsCarryTheChoicesButNotAskOrFull(t *testing.T) {
	got := Launch{Model: "claude-fable-5-1", Permission: "auto", Effort: "xhigh", EffortIsLevel: true,
		Prompt: "fix it", Conversation: "c1", StatusLine: "x"}.CloudArgs(AgentClaude)
	want := []string{"--model", "claude-fable-5-1", "--permission-mode", "auto", "--effort", "xhigh"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("cloud argv = %q, want %q", got, want)
	}
	if got := (Launch{Permission: "ask"}).CloudArgs(AgentClaude); len(got) != 0 {
		t.Fatalf("ask sent %q, want nothing", got)
	}
	if got := (Launch{Permission: "full", Model: "claude-opus-5-5"}).CloudArgs(AgentClaude); !reflect.DeepEqual(got, []string{"--model", "claude-opus-5-5"}) {
		t.Fatalf("full sent %q, want the model alone", got)
	}
}
