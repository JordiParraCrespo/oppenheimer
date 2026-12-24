/**
 * The coding agents this product can launch.
 *
 * A closed union and a frozen config record, deliberately **not a table**:
 * every entry carries behaviour the runner needs code for anyway (how to
 * launch it, where it writes its transcript, which variable scopes its
 * login), so a row would be a second source of truth that could drift from
 * the code that acts on it.
 *
 * Whether *this machine* actually has the agent on PATH is the other half and
 * is a host fact (`host.capabilities`), reported by the runner and shown as a
 * hint on the agent chip — never a gate.
 *
 * This module is data. Its functions are the type guard, because a closed
 * union needs one at every boundary a string arrives at, and the two effort
 * lookups (`effortFor`, `effortLevelFor`), because which levels a session
 * offers depends on its model as well as its agent, and every tier has to ask
 * that the same way, and `clearOf`, which every sender that types into an
 * agent asks. Pi and Oh My Pi are defined in `pi-family.ts`,
 * Antigravity in `antigravity.ts`, ZCode in `zcode.ts`, fx in `fx.ts`, Hermes
 * in `hermes.ts`, Muse in `muse.ts` and Qwen Code in `qwen.ts`, which this
 * record composes. How the
 * runner installs and updates each CLI is
 * `host-setup.ts`, kept apart so the console, which never installs anything,
 * does not load those scripts with the catalog.
 */

import { ANTIGRAVITY_AGENT } from './antigravity.js';
import { CODEX_MODELS } from './codex-models.js';
import {
  CLAUDE_4_6_LEVELS,
  CLAUDE_LEVELS,
  GROK_4_5_LEVELS,
  GROK_LEVELS,
  levels,
} from './effort-levels.js';
import { FX_AGENT } from './fx.js';
import { HERMES_AGENT } from './hermes.js';
import { MUSE_AGENT } from './muse.js';
import { OPENCODE_MODELS } from './opencode-models.js';
import { OMP_AGENT, PI_AGENT } from './pi-family.js';
import { QWEN_AGENT } from './qwen.js';
import { BRACKETED_INPUT, TYPED_INPUT } from './typed-input.js';
import { ZCODE_AGENT } from './zcode.js';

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
 * The values are herdr-core's defaults, which the CLIs here all take.
 */
export interface CodingAgentInput {
  /** The keys that send what was typed. */
  readonly submit: string;
  /** The keys that interrupt a turn. */
  readonly stop: string;
  /** How long to wait between the paste and `submit`, in milliseconds. */
  readonly pasteGapMs: number;
  /**
   * How to empty the agent's prompt before a message is typed into it, for a
   * CLI whose prompt can hold text the person did not leave there: ZCode
   * recalls its last prompt on an Up arrow into an empty prompt (an approval
   * dialog's Up, a wheel over the terminal), and a message typed after it
   * would be sent joined to it. Absent: nothing is sent first. Every sender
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

/**
 * Frozen because it is shared mutable state otherwise: the API and the
 * console both read the same object.
 */
export const CODING_AGENTS: Readonly<Record<CodingAgentId, CodingAgentDefinition>> = Object.freeze({
  'claude-code': Object.freeze({
    id: 'claude-code',
    label: 'Claude Code',
    command: 'claude',
    // Claude Code takes typed keys and an Enter that reach it together for one
    // paste once they are a few hundred characters, and leaves them in its
    // prompt, unsent (2.1.358). The network can join the two writes, so the
    // chat brackets every message; a `/command` and a `!command` run the same.
    input: BRACKETED_INPUT,
    loginTargets: Object.freeze([
      Object.freeze({ host: 'claude.ai' }),
      Object.freeze({ host: 'console.anthropic.com' }),
    ]),
    transcriptLocation: Object.freeze({
      directory: '~/.claude/projects/',
      keyedBy: 'working-directory',
    }),
    configDirEnv: 'CLAUDE_CONFIG_DIR',
    // The family, one row per model, named as the person choosing it knows it.
    //
    // Pinned ids rather than the aliases `claude --help` also takes (`opus`,
    // `sonnet`, `fable`): a row's label names a generation, and the day an alias
    // moves the button would keep its label while the host runs something else.
    // A pinned id can only go stale in the open.
    //
    // The newest of each line, in the order Claude's own model picker lists
    // them. Then, marked `legacy`, the earlier generations the picker keeps
    // under "More models", in its order. Opus 5.6, the default, is refused to
    // an account on zero data retention, which picks Opus 5.5 there.
    //
    // Each effort default is what claude runs the model at unasked. Opus 4.6
    // and Sonnet 4.6 stop short of `xhigh`, which arrived with Opus 4.7, and
    // Haiku 4.5 has no effort at all, since `--effort` changes nothing claude
    // sends for it.
    models: Object.freeze([
      Object.freeze({
        id: 'claude-opus-5-6',
        label: 'Opus 5.6',
        default: true as const,
        effort: levels(CLAUDE_LEVELS, 'medium'),
      }),
      Object.freeze({
        id: 'claude-fable-5-2',
        label: 'Fable 5.2',
        effort: levels(CLAUDE_LEVELS, 'high'),
      }),
      Object.freeze({
        id: 'claude-sonnet-5-6',
        label: 'Sonnet 5.6',
        effort: levels(CLAUDE_LEVELS, 'medium'),
      }),
      Object.freeze({
        id: 'claude-haiku-5-5',
        label: 'Haiku 5.5',
        effort: levels(CLAUDE_LEVELS, 'medium'),
      }),
      Object.freeze({
        id: 'claude-opus-5-5',
        label: 'Opus 5.5',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'medium'),
      }),
      Object.freeze({
        id: 'claude-sonnet-5-5',
        label: 'Sonnet 5.5',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'medium'),
      }),
      Object.freeze({
        id: 'claude-fable-5-1',
        label: 'Fable 5.1',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'high'),
      }),
      Object.freeze({ id: 'claude-haiku-4-5', label: 'Haiku 4.5', legacy: true as const }),
      Object.freeze({
        id: 'claude-sonnet-5',
        label: 'Sonnet 5',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'xhigh'),
      }),
      Object.freeze({
        id: 'claude-opus-5',
        label: 'Opus 5',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'high'),
      }),
      Object.freeze({
        id: 'claude-fable-5',
        label: 'Fable 5',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'xhigh'),
      }),
      Object.freeze({
        id: 'claude-opus-4-8',
        label: 'Opus 4.8',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'xhigh'),
      }),
      Object.freeze({
        id: 'claude-opus-4-7',
        label: 'Opus 4.7',
        legacy: true as const,
        effort: levels(CLAUDE_LEVELS, 'xhigh'),
      }),
      Object.freeze({
        id: 'claude-opus-4-6',
        label: 'Opus 4.6',
        legacy: true as const,
        effort: levels(CLAUDE_4_6_LEVELS, 'high'),
      }),
      Object.freeze({
        id: 'claude-sonnet-4-6',
        label: 'Sonnet 4.6',
        legacy: true as const,
        effort: levels(CLAUDE_4_6_LEVELS, 'high'),
      }),
    ]),
    launch: Object.freeze({
      model: Object.freeze(['--model', '<model>']),
      // `--session-id` takes a UUID and refuses one that already exists, which
      // is exactly the property wanted: the session's own id names the
      // conversation once, and `--resume` reopens it by that name afterwards.
      conversation: Object.freeze({
        create: Object.freeze(['--session-id', '<conversation>']),
        resume: Object.freeze(['--resume', '<conversation>']),
      }),
      // `--teleport` checks out a claude.ai/code session's branch in a clean
      // checkout of its repository and opens its conversation there, under an
      // id of Claude Code's choosing; `--continue` reopens the newest one in
      // the folder, which in a session's own worktree is that one.
      teleport: Object.freeze({
        start: Object.freeze(['--teleport', '<teleport>']),
        resume: Object.freeze(['--continue']),
      }),
      permission: Object.freeze({
        // `--permission-mode` choices, read off claude 2.1.300's own `--help`.
        // `auto` is Claude Code's auto mode, which checks each action before
        // it runs; `acceptEdits` would still prompt on every shell command.
        ask: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'manual']),
          env: Object.freeze({}),
        }),
        auto: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'auto']),
          env: Object.freeze({}),
        }),
        full: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'bypassPermissions']),
          env: Object.freeze({}),
        }),
      }),
      // `--effort <level>`, whose `--help` lists low | medium | high | xhigh | max.
      effort: Object.freeze({
        argv: Object.freeze(['--effort', '<effort>']),
        env: Object.freeze({}),
      }),
      // `claude [options] [command] [prompt]`, whose own help calls the
      // positional "Your prompt" and the default mode "an interactive
      // session" — so this starts the TUI with the task already in it.
      prompt: Object.freeze(['<prompt>']),
    }),
  }),
  codex: Object.freeze({
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    // Codex's prompt takes an Enter within 120 ms of a burst of typed keys for
    // a newline in a paste (`PASTE_ENTER_SUPPRESS_WINDOW`, codex-rs/tui's
    // `paste_burst.rs`), longer than the chat waits before its Enter, so the
    // chat brackets every message, one line too. An explicit paste clears that
    // window, so the Enter after it sends.
    input: BRACKETED_INPUT,
    loginTargets: Object.freeze([
      Object.freeze({ host: 'auth.openai.com' }),
      Object.freeze({ host: 'platform.openai.com' }),
      Object.freeze({ host: 'chatgpt.com' }),
    ]),
    transcriptLocation: Object.freeze({
      directory: '~/.codex/sessions/',
      keyedBy: 'session-id',
    }),
    configDirEnv: 'CODEX_HOME',
    models: CODEX_MODELS,
    launch: Object.freeze({
      // A session is a terminal nobody is watching, so it cannot depend on
      // the state of a server shared with whatever else the host runs. Codex
      // reuses a background app-server across invocations, and when the one
      // already running is a different release it refuses with a modal — "run
      // without daemon this time", offered to a reader who is not there —
      // which hangs the session for good. Measured on a host with a stale
      // 0.159.0 daemon beside 0.159.2: every codex session stopped on that
      // dialog until a key was pressed. `--no-daemon` answers it up front,
      // and each session is its own process either way.
      always: Object.freeze(['--no-daemon']),
      model: Object.freeze(['--model', '<model>']),
      // Codex names its own conversation, so there is nothing to pin on a
      // create — but it does not need one. `codex resume` filters by working
      // directory (that is what `--all` turns off, read off 0.159.2's own
      // `--help`), and a session's worktree is its own directory that is never
      // reused, so "the most recent conversation here" is this session's and
      // no other's. With nothing to resume it opens a fresh Codex rather than
      // failing, which is what a session whose agent never got going needs.
      conversation: Object.freeze({
        resume: Object.freeze(['resume', '--last']),
        resumeLeads: true,
      }),
      permission: Object.freeze({
        // Read off codex-cli 0.155.1's own `--help`. `--approve-for-me` is that
        // CLI's own name for the middle level, and is more than the flag pair it
        // replaces: it routes approvals through an automatic review.
        ask: Object.freeze({
          argv: Object.freeze(['--ask-for-approval', 'on-request', '--sandbox', 'workspace-write']),
          env: Object.freeze({}),
        }),
        auto: Object.freeze({ argv: Object.freeze(['--approve-for-me']), env: Object.freeze({}) }),
        full: Object.freeze({
          argv: Object.freeze(['--dangerously-bypass-approvals-and-sandbox']),
          env: Object.freeze({}),
        }),
      }),
      // No flag: the `model_reasoning_effort` config key, set per invocation.
      effort: Object.freeze({
        argv: Object.freeze(['-c', 'model_reasoning_effort=<effort>']),
        env: Object.freeze({}),
      }),
      // `codex [OPTIONS] [PROMPT]`, documented as "Optional user prompt to
      // start the session". Not the `exec` subcommand, which is the
      // non-interactive one and would give the person no terminal to take over.
      prompt: Object.freeze(['<prompt>']),
    }),
  }),
  opencode: Object.freeze({
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    input: TYPED_INPUT,
    // OpenCode is not one vendor: `opencode auth login` signs in to whichever
    // provider is picked, so it prints OpenCode Zen's own login or that
    // provider's — Anthropic's, OpenAI's, or GitHub Copilot's device flow.
    loginTargets: Object.freeze([
      Object.freeze({ host: 'opencode.ai' }),
      Object.freeze({ host: 'claude.ai' }),
      Object.freeze({ host: 'console.anthropic.com' }),
      Object.freeze({ host: 'auth.openai.com' }),
      Object.freeze({ host: 'chatgpt.com' }),
      Object.freeze({ host: 'github.com', path: '/login/device' }),
    ]),
    // One SQLite database for every session, keyed by OpenCode's own session
    // id (`~/.local/share/opencode/opencode.db`, as Orca's session scanner
    // reads it).
    transcriptLocation: Object.freeze({
      directory: '~/.local/share/opencode/',
      keyedBy: 'session-id',
    }),
    // No `configDirEnv`. OpenCode keeps its logins in
    // `$XDG_DATA_HOME/opencode/auth.json`, and `OPENCODE_CONFIG_DIR` moves the
    // config but not the credentials; the only variable that moves them is
    // the machine's whole data home, which would relocate every XDG program in
    // the window along with it. That is not one login per directory, so the
    // accounts slice has nothing to set here until OpenCode has a variable of
    // its own.
    models: OPENCODE_MODELS,
    launch: Object.freeze({
      model: Object.freeze(['--model', '<model>']),
      // OpenCode keys its sessions by project, and a project is the directory
      // it was started in — which for a session is its own worktree, never
      // reused — so `--continue` ("continue the last session", 1.18.33's own
      // `--help`) reopens this session's conversation and nobody else's. Like
      // Codex it names its own conversation, so there is nothing to pin on a
      // create, and with nothing to continue it opens a fresh OpenCode rather
      // than failing.
      //
      // A direct session runs in a folder that is not its own, though, and
      // another OpenCode there makes "the last session" someone else's. So a
      // session whose conversation the runner has heard its OpenCode work in
      // reopens that one by its id (`--session`, the same `--help`).
      conversation: Object.freeze({
        resume: Object.freeze(['--continue']),
        reopen: Object.freeze(['--session', '<conversation>']),
      }),
      // Read off opencode 1.18.32's own `--help` and `debug agent build`.
      //
      // The TUI has one approval flag, `--auto` ("auto-approve permissions
      // that are not explicitly denied"), which is Full access. The two levels
      // below it are configuration: `OPENCODE_PERMISSION` inlines a
      // `permission` block, and its rules land *after* the build agent's
      // default `"*": "allow"`, so they win. That default is also why the env
      // is not optional: an Ask started without it would be Full access under
      // another name.
      //
      // Ask asks before edits, commands and anything that reaches the
      // internet; Auto lets edits through and still asks for the
      // rest, as Claude Code's `acceptEdits` does. Reads keep OpenCode's own
      // rules, which ask before an `.env` file.
      permission: Object.freeze({
        ask: Object.freeze({
          argv: Object.freeze([]),
          env: Object.freeze({
            OPENCODE_PERMISSION:
              '{"edit":"ask","bash":"ask","webfetch":"ask","websearch":"ask","codesearch":"ask"}',
          }),
        }),
        auto: Object.freeze({
          argv: Object.freeze([]),
          env: Object.freeze({
            OPENCODE_PERMISSION:
              '{"edit":"allow","bash":"ask","webfetch":"ask","websearch":"ask","codesearch":"ask"}',
          }),
        }),
        full: Object.freeze({ argv: Object.freeze(['--auto']), env: Object.freeze({}) }),
      }),
      // A level is the model's *variant*, and the TUI has no flag for one
      // (`--variant` is `opencode run`'s only), so it is inline configuration
      // giving the build agent the model and the variant. The model is named
      // again because OpenCode applies an agent's `variant` only while that
      // agent runs its own configured `model`. `none` is no variant at all.
      effort: Object.freeze({
        argv: Object.freeze([]),
        env: Object.freeze({
          OPENCODE_CONFIG_CONTENT: '{"agent":{"build":{"model":"<model>","variant":"<effort>"}}}',
        }),
        unset: 'none' as const,
      }),
      // `opencode [project] --prompt <text>`, which starts the TUI with the
      // task in it; `opencode run` is the non-interactive one.
      prompt: Object.freeze(['--prompt', '<prompt>']),
    }),
  }),
  grok: Object.freeze({
    id: 'grok',
    label: 'Grok',
    // xAI's Grok Build CLI (`@xai-official/grok`, or `x.ai/cli/install.sh`),
    // whose binary is `grok`.
    command: 'grok',
    input: TYPED_INPUT,
    // `grok login` signs in through `accounts.x.ai/sign-in`, and `--oauth`
    // through `auth.x.ai`: the two hosts grok 1.0.41 carries for a login.
    // `grok.com` and `console.x.ai` are what it links for a subscription or an
    // API key, not a sign-in, so they stay off the list.
    loginTargets: Object.freeze([
      Object.freeze({ host: 'accounts.x.ai' }),
      Object.freeze({ host: 'auth.x.ai' }),
    ]),
    // `~/.grok/sessions/<url-encoded cwd>/<session id>/`, grouped by working
    // directory as Claude Code's are, per the guide grok installs beside itself.
    transcriptLocation: Object.freeze({
      directory: '~/.grok/sessions/',
      keyedBy: 'working-directory',
    }),
    // "Override config directory (default: `~/.grok`)", and `auth.json` lives
    // in that directory, so it scopes the login and nothing else.
    configDirEnv: 'GROK_HOME',
    // The Grok models the CLI offers, newest first, with the ids `grok
    // --model` takes. 4.6 is the default because it is the CLI's own (grok
    // 1.0.70's built-in `default_models.json` reads `"default": "grok-4.6"`,
    // with 4.5 beside it); 4.7 is xAI's newest, which the CLI lists once the
    // account's catalog is fetched after sign-in. Same seed argument as the
    // others: nothing probes yet whether a given account's `grok` offers 4.7.
    //
    // Each row's levels are that model's own menu: grok takes the canonical
    // `none` to `max` on `--reasoning-effort` but "a model only accepts the
    // levels its menu advertises" (1.0.70's `--help`), and xAI's reasoning
    // guide gives the same menus for the API, `high` the default on all three.
    models: Object.freeze([
      Object.freeze({
        id: 'grok-4.7',
        label: 'Grok 4.7',
        effort: levels(GROK_LEVELS, 'high'),
      }),
      Object.freeze({
        id: 'grok-4.6',
        label: 'Grok 4.6',
        default: true as const,
        effort: levels(GROK_LEVELS, 'high'),
      }),
      Object.freeze({
        id: 'grok-4.5',
        label: 'Grok 4.5',
        effort: levels(GROK_4_5_LEVELS, 'high'),
      }),
    ]),
    launch: Object.freeze({
      model: Object.freeze(['--model', '<model>']),
      // The same shape as Claude Code's, and the same constraint read off grok
      // 1.0.44's `--help`: `--session-id` names a **new** conversation and
      // refuses a UUID that already exists, so it is only ever sent on create;
      // `--resume` takes that id back.
      conversation: Object.freeze({
        create: Object.freeze(['--session-id', '<conversation>']),
        resume: Object.freeze(['--resume', '<conversation>']),
      }),
      // `--permission-mode` choices, read off grok 1.0.41's own `--help`:
      // `default | acceptEdits | auto | dontAsk | bypassPermissions | plan`,
      // Claude Code's vocabulary. `default` asks before edits and commands.
      permission: Object.freeze({
        ask: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'default']),
          env: Object.freeze({}),
        }),
        auto: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'acceptEdits']),
          env: Object.freeze({}),
        }),
        full: Object.freeze({
          argv: Object.freeze(['--permission-mode', 'bypassPermissions']),
          env: Object.freeze({}),
        }),
      }),
      // `--reasoning-effort <level>`, which grok refuses to start on a name it lacks.
      effort: Object.freeze({
        argv: Object.freeze(['--reasoning-effort', '<effort>']),
        env: Object.freeze({}),
      }),
      // `grok [OPTIONS] [PROMPT]`, whose help calls the positional "Initial
      // prompt for the interactive session". Not `-p`, which is single-turn
      // and exits.
      prompt: Object.freeze(['<prompt>']),
    }),
  }),
  pi: PI_AGENT,
  omp: OMP_AGENT,
  antigravity: ANTIGRAVITY_AGENT,
  zcode: ZCODE_AGENT,
  fx: FX_AGENT,
  hermes: HERMES_AGENT,
  muse: MUSE_AGENT,
  qwen: QWEN_AGENT,
  shell: Object.freeze({
    id: 'shell',
    // The design's own name for it.
    label: 'Blank terminal',
    // The host's own login shell, nothing launched in it: a session that is
    // only a worktree and a terminal. No models, no approvals, no effort, and
    // no first task — what somebody types in the composer still names the
    // session, and they type the first command themselves.
    command: '',
    models: Object.freeze([]),
    launch: Object.freeze({ taskIsNote: true as const }),
  }),
});

const CODING_AGENT_ID_SET = new Set<string>(CODING_AGENT_IDS);

export function isCodingAgentId(value: unknown): value is CodingAgentId {
  return typeof value === 'string' && CODING_AGENT_ID_SET.has(value);
}

/**
 * How to empty `agent`'s prompt before a message is typed into it, or
 * undefined for an agent that needs nothing (and for any id that is not a
 * catalog agent: a vendor's cloud agent is not typed into).
 */
export function clearOf(agent: string): CodingAgentClear | undefined {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].input?.clear : undefined;
}

/** Whether every message to `agent` goes as a bracketed paste (`CodingAgentInput.bracketed`). */
export function bracketedOf(agent: string): boolean {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].input?.bracketed === true : false;
}

/** Whether `agent` sends a file only with words (`CodingAgentInput.filesNeedText`). */
export function filesNeedTextOf(agent: string): boolean {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].input?.filesNeedText === true : false;
}

/**
 * The agents a host can start in their vendor's cloud with the host's own CLI
 * and sign-in, a session in the place `cloud` with a host: Claude Code with
 * `claude --cloud`, Codex as a thread in Codex cloud. The task runs on the
 * vendor's machines; the host only starts it, and for Codex reads where it
 * stands.
 */
export const HOST_CLOUD_AGENT_IDS = [
  'claude-code',
  'codex',
  'antigravity',
] as const satisfies readonly CodingAgentId[];

export type HostCloudAgentId = (typeof HOST_CLOUD_AGENT_IDS)[number];

export function isHostCloudAgent(value: unknown): value is HostCloudAgentId {
  return HOST_CLOUD_AGENT_IDS.some((agent) => agent === value);
}

/**
 * Whether a host can continue a cloud session of `agent` in a worktree of its
 * own (the catalog's `launch.teleport`): Claude Code's, `claude --teleport`.
 */
export function canTeleport(agent: unknown): agent is CodingAgentId {
  return isCodingAgentId(agent) && CODING_AGENTS[agent].launch.teleport !== undefined;
}

/**
 * The effort levels a session of `agent` on `model` offers, or `undefined` when
 * it has none — the blank terminal, Haiku under Claude Code, or a model id the
 * catalog does not list (an alias such as `opus`), whose levels nobody here
 * knows. No model is the agent's default model, because that is what runs.
 */
export function effortFor(
  agent: CodingAgentId,
  model: string | null,
): CodingAgentEffort | undefined {
  const { models } = CODING_AGENTS[agent];
  const row = model === null ? models.find((m) => m.default) : models.find((m) => m.id === model);
  return row?.effort;
}

/**
 * The effort a launch of `agent` on `model` records, given what was asked for:
 * the level when that model offers it, and null — the CLI's own default —
 * otherwise. The one rule for every writer: a session's create, the fold of
 * its log, and an automation's revision. The runner's generated table drops
 * the same levels, so what is recorded is what ran.
 *
 * An agent this build does not know keeps a name from the union: it cannot be
 * checked here, and a newer runner may know it.
 */
export function effortLevelFor(
  agent: string | null,
  model: string | null,
  requested: unknown,
): SessionEffort | null {
  if (!SESSION_EFFORTS.includes(requested as SessionEffort)) return null;
  const level = requested as SessionEffort;
  if (!agent || !isCodingAgentId(agent)) return level;
  return effortFor(agent, model)?.levels.includes(level) ? level : null;
}
