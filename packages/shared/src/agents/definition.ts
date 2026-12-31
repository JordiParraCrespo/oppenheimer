/**
 * What an agent's catalog entry is made of: the closed lists of ids,
 * permissions and efforts, and the shape of a definition. Apart from
 * `catalog.ts`, which composes the entries and re-exports all of this, so an
 * agent's own file (`fx.ts`, `muse.ts`, …) names its types without importing
 * the record that imports it.
 */

/**
 * Every agent id, in display order.
 *
 * `shell` is the plain terminal: no agent at all, window 0 is the host's own
 * login shell in the worktree. It lives here rather than beside the list
 * because the console picks it from the same engine button and the runner
 * reads the same id off `session.create`.
 */
export const CODING_AGENT_IDS = [
  'claude-code',
  'codex',
  'opencode',
  'grok',
  'pi',
  'omp',
  'antigravity',
  'zcode',
  'fx',
  'hermes',
  'muse',
  'qwen',
  'shell',
] as const;

export type CodingAgentId = (typeof CODING_AGENT_IDS)[number];

/** Where an agent keeps the conversation transcript, and what it keys it by. */
export interface CodingAgentTranscriptLocation {
  /** Directory the CLI writes transcripts into, `~`-relative as the CLI documents it. */
  readonly directory: string;
  /**
   * What names a transcript inside that directory. Claude Code keys by the
   * working directory, which is why a session's directory name is never
   * reused: a new session landing on a retired name would inherit a
   * stranger's history.
   */
  readonly keyedBy: 'working-directory' | 'session-id';
}

/**
 * What the agent may do on the host without asking, in the product's own three
 * words rather than any one CLI's.
 *
 * The console draws these three and only these: a hand for "Ask for approval",
 * a shield for "Auto", an alert ring for "Full access" — the last in
 * a warning tone, because it is the one that changes a machine unattended.
 */
export const SESSION_PERMISSIONS = ['ask', 'auto', 'full'] as const;

export type SessionPermission = (typeof SESSION_PERMISSIONS)[number];

/**
 * The level a session starts at when nobody picked one: "Auto",
 * never "Full access", so no start path bypasses the agent's own checks.
 */
export const DEFAULT_SESSION_PERMISSION: SessionPermission = 'auto';

/**
 * Every effort level name any CLI here takes: the wire's and the columns'
 * vocabulary, and **not a scale**. Which names a launch may carry, and in what
 * order they run from faster to smarter, is each model's own list
 * (`CodingAgentModel.effort`); a name the session's model does not list is
 * recorded as none and never sent (`effortLevelFor`).
 *
 * The names are the CLIs' own, so a recorded level is the level the CLI was
 * started at. `none` is thinking switched off, which only a model that does
 * not think unasked offers (Haiku under OpenCode); `ultra` is Codex's level
 * above `max`, which also lets the agent hand work to sub-agents.
 */
export const SESSION_EFFORTS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
] as const;

export type SessionEffort = (typeof SESSION_EFFORTS)[number];

/**
 * The effort levels one model offers, from faster to smarter, and the one its
 * CLI runs when nobody asks — where the slider's knob starts. How a level is
 * spelled on the command line is the agent's (`CodingAgentLaunch.effort`).
 */
export interface CodingAgentEffort {
  readonly levels: readonly SessionEffort[];
  readonly default: SessionEffort;
}

/**
 * How one agent is told an effort level: the argv and environment a level
 * becomes, with `<effort>` replaced by the level's name and `<model>` by the
 * model's id **inside** each word, since no CLI here takes the level as a word
 * of its own (`model_reasoning_effort=<effort>`, OpenCode's JSON). Both are
 * safe to splice: a level is a name from `SESSION_EFFORTS`, and a level is only
 * spelled for a model the catalog lists with it, whose id is catalog data.
 *
 * `unset` is the level that is the CLI left alone, which sends nothing.
 *
 * The environment names never meet a permission level's: the spec holds that,
 * and the runner lets the permission level win if they ever did.
 */
export interface CodingAgentEffortSpelling extends CodingAgentLaunchLevel {
  readonly unset?: SessionEffort;
}

/** One model the engine button offers, inside its agent's pane. */
export interface CodingAgentModel {
  /** Passed to the agent verbatim, so it is a name that CLI's `--model` takes. */
  readonly id: string;
  /** What the button and the row read ("Opus 5.5"). */
  readonly label: string;
  /** Offered first, and what a session with no model chosen runs. */
  readonly default?: true;
  /**
   * The effort levels this model's CLI offers for it. Per model because that is
   * where the CLIs put them: Codex's Luna stops at `max` where Sol goes on to
   * `ultra`, Claude Code starts Opus at `medium` and Fable at `high`, and
   * Haiku takes no effort at all under Claude Code.
   *
   * Absent: this model has no notion of effort, and the console hides the
   * slider.
   */
  readonly effort?: CodingAgentEffort;
  /**
   * An earlier generation the CLI still takes: offered behind "More models"
   * rather than in the agent's own list, the way the vendor's own picker
   * keeps it, so the everyday choices stay a short list. A session can still
   * run on one, and one already chosen stays chosen.
   */
  readonly legacy?: true;
}

/**
 * One permission level as the host starts the agent with it: the argv appended
 * to `command`, and the environment set on that process alone.
 *
 * Both halves are one object because together they *are* the level. A CLI
 * whose approvals are a flag (Claude Code, Codex) has an empty `env`; one whose
 * approvals are configuration (OpenCode's `OPENCODE_PERMISSION`) states them
 * there. The runner emits the two together or not at all — the env as an
 * `env NAME=value` prefix on window 0's command line, so a shell tab opened
 * beside the agent does not inherit it — and there is no path that rebuilds
 * one half without the other.
 */
export interface CodingAgentLaunchLevel {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/**
 * How one agent is told what the person chose: argv, not prose.
 *
 * Every argv is the **argument vector** to append to `command`, so the runner
 * concatenates rather than parses, and a value that would need quoting cannot
 * become a second word by accident. `<model>` and `<prompt>` are the
 * placeholders, each replaced where it stands in its word: a word of its own
 * for most, inside one for a CLI whose flag must carry its value
 * (`--prompt-interactive=<prompt>`).
 *
 * Effort's spelling is here, once per agent; which levels a model offers is
 * its own row's.
 */
export interface CodingAgentLaunch {
  /**
   * Flags every launch of this agent carries, before anything a caller chose.
   * They are how the session is run rather than what it is asked to do, so
   * they are not a level and nothing in the console offers them.
   */
  readonly always?: readonly string[];
  /** Absent: this agent takes no model. */
  readonly model?: readonly string[];
  /**
   * The model and its effort level go in a settings file of the agent's own,
   * which the runner edits before each launch, rather than on its command
   * line: for a CLI with no `--model`. The value names the file and how it is
   * edited, which is the runner's code (`sessions/adapters/agentmodel`).
   *
   * `zcode`: `defaultModelSelection` in `~/.zcode/v2/provider_config.json`,
   * which every new ZCode starts from. The provider saved there is kept,
   * since which plan serves a model is the person's sign-in and not the
   * catalog's, and only the model and its `reasoningLevel` change. With none
   * saved yet, or when ZCode's own catalog on the host does not list the
   * model under that provider (the Start plan has no GLM-5.3), nothing is
   * written and ZCode starts on the model it had.
   *
   * The file is the host's, so the choice outlives the session: the next
   * `zcode` the person starts by hand opens on it too.
   */
  readonly modelFile?: 'zcode';
  /**
   * How the agent's own conversation is named and reopened, with
   * `<conversation>` substituted whole.
   *
   * These CLIs already keep the transcript — `transcriptLocation` is where —
   * so a session that ends does not lose what was said; what was missing is a
   * name both sides agree on. `create` pins the agent's conversation to the
   * session's own id, and `resume` reopens that conversation in the same
   * worktree, so a stopped session is continued rather than read back.
   *
   * `create` absent, `resume` present: the CLI cannot be told an id but can
   * reopen one it chose (Codex, OpenCode), so the id is discovered from the
   * transcript rather than assigned.
   *
   * Both absent: this agent has no conversation to resume (a plain shell).
   */
  readonly conversation?: {
    readonly create?: readonly string[];
    readonly resume: readonly string[];
    /**
     * The resume form is a subcommand, so it leads the argv instead of
     * following it: `codex resume --last --model …`, never `codex --model …
     * resume --last`.
     */
    readonly resumeLeads?: boolean;
    /**
     * Reopens a conversation by its name, on a restart, in place of `resume`,
     * for an agent whose `resume` names none, since another of the same agent
     * in the same folder makes "the last one" someone else's: OpenCode's, the
     * one the runner heard its process work in, and Qwen Code's, the
     * session's own once Qwen has written it (its by-id resume exits before
     * that).
     */
    readonly reopen?: readonly string[];
  };
  /**
   * How a session continues a conversation that ran in the agent's cloud,
   * with `<teleport>` substituted whole by the cloud session's id: `start`
   * pulls its branch and history into the worktree in place of a fresh
   * conversation, and `resume` reopens what that left, on a restart. Neither
   * names the conversation, since the cloud session already has a name of
   * its own, and no first task rides along: the conversation holds it.
   *
   * Absent: this agent has no cloud session to bring to a host.
   */
  readonly teleport?: {
    readonly start: readonly string[];
    readonly resume: readonly string[];
  };
  /**
   * How a host starts the agent's conversation in its vendor's cloud, for a
   * cloud session (`HOST_CLOUD_AGENT_IDS`): Antigravity's Remote Agents,
   * `agy --remote-agent`, with `<project>` replaced inside its word by the
   * name of the vendor's remote project the session's project maps to. The
   * first task follows as the catalog's `prompt` form; the cloud keeps the
   * conversation, and the host's CLI only starts it.
   *
   * Absent: the agent's cloud is not started from this form.
   */
  readonly remote?: readonly string[];
  /**
   * Absent: this agent has no notion of approvals (a plain shell). The console
   * hides the permission chip and sends no level, and the session records none.
   */
  readonly permission?: Readonly<Record<SessionPermission, CodingAgentLaunchLevel>>;
  /** Absent: no model of this agent takes an effort. */
  readonly effort?: CodingAgentEffortSpelling;
  /**
   * How the person's first task reaches the agent, with `<prompt>` replaced
   * where it stands — always in the **last** argv word: Claude Code, Codex and
   * Grok take it as a trailing positional, OpenCode as the value of its
   * trailing `--prompt`, and Qwen Code inside its last word
   * (`--prompt-interactive=<prompt>`), since a value of its own that starts
   * with `-` is read as a flag.
   *
   * A launch option, never a message typed at the running TUI: these CLIs do
   * not take a first task that way, and "the TUI is up" has no moment to race
   * against. In argv the task is present before the agent starts, with nothing
   * to synchronise.
   *
   * Absent: this agent takes no task on the command line, and the person types
   * the first one themselves.
   */
  readonly prompt?: readonly string[];
  /**
   * The first task is a note for whoever reads the session, not something the
   * agent reads: the blank terminal's names the session, and a bot then types
   * into the terminal itself. An agent with no `prompt` that is not marked so
   * (ZCode, Muse) would drop a task, so a caller that requires one refuses it.
   */
  readonly taskIsNote?: true;
}

/**
 * A vendor login the console may turn into a button: a host, compared for
 * equality, and optionally a path the URL's path must start with.
 *
 * Hosts are hosts and not regex, so a match is host equality: `claude.ai` and
 * `claude.ai.attacker.test` differ only by a suffix. GitHub is a login host
 * only at `/login/device`, which is what `path` says.
 */
export interface CodingAgentLoginTarget {
  readonly host: string;
  readonly path?: string;
}

/**
 * How the runner installs a CLI on a host that does not have it, unattended
 * and as the person's own account: no `sudo`, no terminal, nothing on stdin.
 *
 * Each platform's entry is a POSIX `sh` script, run with `sh -c`, and a
 * user-level destination. A vendor that publishes release binaries with
 * checksums is installed from its latest release, verified against that
 * checksum before it is unpacked or run (`release-install.ts`); one that
 * publishes on npm is installed from the registry, which checks each
 * package's integrity. A platform with no entry is one the runner does not
 * install on; it says so rather than guessing.
 *
 * `bin` is the directory, `~`-relative, the script leaves the executable in.
 * The runner puts every catalog `bin` on its own `PATH` at start, so a CLI it
 * installed is found by the next probe and by the sessions' tmux server
 * without the person editing a shell profile the service never reads.
 */
export interface HostInstall {
  readonly macos?: string;
  readonly linux?: string;
  readonly bin: string;
}

/**
 * How a CLI was installed, told from where its executable really lives: the
 * first entry whose `pathContains` is a substring of the resolved path names
 * the `<method>` an updater that needs one is given.
 */
export interface InstallMethod {
  readonly method: string;
  readonly pathContains: string;
}

/**
 * How a message is typed into the agent's terminal by something other than
 * a person: another agent delegating work to it, or the runner on its
 * behalf. It is pasted (bracketed, when the CLI asked for that), then
 * `submit` is typed after `pasteGapMs`: a CLI that reads an Enter arriving
 * with the paste as part of the paste leaves the message unsent.
 *
 * The values are herdr-core's defaults, but for a CLI that takes another key (Grok's and Hermes' stop).
 */
export interface CodingAgentInput {
  /** The keys that send what was typed. */
  readonly submit: string;
  /** The keys that interrupt a turn, which the chat's Stop reads through `stopOf`. */
  readonly stop: string;
  /**
   * The CLI asks for `stop` twice before it interrupts, and this is how long
   * after the first the second goes, in milliseconds: two in one write read as
   * another key. OpenCode answers the first with "esc again to interrupt".
   * Absent: once is enough. The chat reads it through `stopAgainMsOf`.
   */
  readonly stopAgainMs?: number;
  /**
   * `stop` quits the CLI when it comes twice within this long, in milliseconds,
   * or at an empty prompt, so the chat never presses it twice within this
   * long, nor at the prompt (Hermes). Absent: a second does not quit it. The chat reads it through `stopQuitsMsOf`.
   */
  readonly stopQuitsMs?: number;
  /** How long to wait between the paste and `submit`, in milliseconds. */
  readonly pasteGapMs: number;
  /**
   * How to empty the agent's prompt before a message is typed into it, for a
   * CLI whose prompt can hold text the person did not leave there: ZCode
   * recalls its last prompt on an Up arrow into an empty prompt (an approval
   * dialog's Up, a wheel over the terminal), and Claude Code, Grok and Qwen Code
   * put back the message of a turn stopped before its first word. A message
   * typed after it would be sent joined to it. Absent: nothing is sent first. Every sender
   * reads it through `clearOf`.
   */
  readonly clear?: CodingAgentClear;
  /**
   * Every message the chat types goes as a bracketed paste, a single line
   * too, for a CLI that takes an Enter right after unbracketed text for a
   * newline in a paste: agy reads one within 10 ms of the last typed key as
   * pasted, and the browser's own gap does not survive the relay and the
   * network, which can hand both over at once. The brackets end the paste
   * where the message does. Absent: one line is typed as keys. Every sender
   * reads it through `bracketedOf`; the runner pastes bracketed already.
   */
  readonly bracketed?: boolean;
  /**
   * A file goes only with words: the CLI attaches a pasted file's path but
   * takes no Enter on a prompt that holds no text, so a file sent alone stays
   * in the prompt, unsent (agy 1.5.30 trims the prompt's text and sends
   * nothing when it is empty, whatever is attached). Absent: a file can go
   * alone. Every sender reads it through `filesNeedTextOf`.
   */
  readonly filesNeedText?: boolean;
  /**
   * What is typed, each line then `submit`, before the runner ends the
   * agent's terminal (a stop, a close): for an agent whose work outlives its
   * terminal, the lines that end that work. Absent: ending the terminal ends
   * the agent.
   */
  readonly quit?: readonly string[];
}

/**
 * The keys that empty an agent's prompt, and how long to wait before typing
 * after them: a TUI that empties its prompt on its next render takes words
 * sent in the same burst into the prompt it has not emptied yet.
 */
export interface CodingAgentClear {
  readonly keys: string;
  readonly settleMs: number;
}

export interface CodingAgentDefinition {
  readonly id: CodingAgentId;
  readonly label: string;
  /**
   * The executable the runner launches inside the session's tmux window.
   * Empty for the plain terminal, whose window 0 is the host's login shell.
   */
  readonly command: string;
  /**
   * The vendor logins the CLI prints when it needs an account, so the console
   * can turn one into a button.
   *
   * **This is the only statement of them.** Both enforcements are generated
   * from it: the link's check (`sessionSnapshotSchema.loginUrl` in
   * `../protocol/primitives.ts`, whose pattern survives into the emitted JSON
   * Schema) and the runner's own allowlist (`launch_catalog.gen.go`, which the
   * screen classifier reads per agent). A URL on any other host, or from any
   * other agent's screen, never becomes a button.
   *
   * Absent: nothing this entry prints is a login, and a URL a plain shell shows
   * is never turned into a button.
   */
  readonly loginTargets?: readonly CodingAgentLoginTarget[];
  /**
   * Where the CLI writes the transcript the first prompt is read from.
   * Absent: there is no transcript (a plain shell).
   */
  readonly transcriptLocation?: CodingAgentTranscriptLocation;
  /**
   * The environment variable that scopes the agent's credential to a
   * directory. One login per configuration directory, not one per machine —
   * which is what makes the later accounts slice possible without changing
   * anything global on the host.
   *
   * Absent: there is no login to scope (a plain shell), or no variable yet
   * that moves this agent's credentials and nothing else (OpenCode).
   */
  readonly configDirEnv?: string;
  /**
   * The models the engine button offers for this agent, in display order.
   *
   * Empty is a real answer and not a gap: the console picks such an agent
   * outright and the button names the agent itself, which is what a blank
   * terminal wants. Every agent here carries a **seed** — the models its CLI
   * documents, not ids invented for the picker — and which of them a given
   * machine's CLI actually knows is not probed yet; until it is, an unknown id
   * fails in the session's own terminal, where the person can see it.
   */
  readonly models: readonly CodingAgentModel[];
  /** What the person's three choices mean to this CLI. */
  readonly launch: CodingAgentLaunch;
  /**
   * How a message is typed into it (`CodingAgentInput`). Absent for the plain
   * terminal, which takes a line and Enter like any shell.
   */
  readonly input?: CodingAgentInput;
}
