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
 * record composes; what an entry is made of is `definition.ts`. How the
 * runner installs and updates each CLI is
 * `host-setup.ts`, kept apart so the console, which never installs anything,
 * does not load those scripts with the catalog.
 */

import { ANTIGRAVITY_AGENT } from './antigravity.js';
import { CODEX_MODELS } from './codex-models.js';
import {
  CODING_AGENT_IDS,
  type CodingAgentClear,
  type CodingAgentDefinition,
  type CodingAgentEffort,
  type CodingAgentId,
  SESSION_EFFORTS,
  type SessionEffort,
} from './definition.js';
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

export * from './definition.js';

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
    //
    // Stopped before its first word, it takes the message back into its
    // prompt, which the next one would be sent joined to. Ctrl+U takes the
    // line up to the cursor, or the break before it, and the cursor is left at
    // the end: 32 emptied one line, three, and one wrapped over four rows, and
    // do nothing to an empty prompt (watched, 2.1.358).
    input: Object.freeze({
      ...BRACKETED_INPUT,
      clear: Object.freeze({ keys: '\u0015'.repeat(32), settleMs: 100 }),
    }),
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
    input: Object.freeze({ ...TYPED_INPUT, stopAgainMs: 200 }),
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
    // Escape only answers "Press Ctrl+c to cancel the turn", so its stop is
    // Ctrl+C, which at rest does no more than clear the prompt (1.0.122,
    // watched). Stopped before its first word it puts the message back in the
    // prompt; Ctrl+U empties it whole, several lines too.
    input: Object.freeze({
      ...TYPED_INPUT,
      stop: '\u0003',
      clear: Object.freeze({ keys: '\u0015', settleMs: 100 }),
    }),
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

/** The keys that stop `agent`'s turn; Escape for one the catalog does not know. */
export function stopOf(agent: string): string {
  const input = isCodingAgentId(agent) ? CODING_AGENTS[agent].input : undefined;
  return (input ?? TYPED_INPUT).stop;
}

/** How long after the first `agent` takes the second key that stops it (`CodingAgentInput.stopAgainMs`). */
export function stopAgainMsOf(agent: string): number | undefined {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].input?.stopAgainMs : undefined;
}

/** How long after one the key that stops `agent` would quit it (`CodingAgentInput.stopQuitsMs`). */
export function stopQuitsMsOf(agent: string): number | undefined {
  return isCodingAgentId(agent) ? CODING_AGENTS[agent].input?.stopQuitsMs : undefined;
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

/** The model a session of `agent` runs when nobody picks one: the default, else its first. The blank terminal has none. */
export function defaultModelFor(agent: CodingAgentId): string | null {
  const { models } = CODING_AGENTS[agent];
  return (models.find((model) => model.default) ?? models[0])?.id ?? null;
}

/**
 * Whether a session on `agent` receives the task it starts with: on its
 * command line (Qwen Code's inside its `--prompt-interactive=`), or as the
 * blank terminal's note. Muse and ZCode take none, so the task's work would
 * never reach them.
 */
export function agentTakesTask(agent: CodingAgentId): boolean {
  const { launch } = CODING_AGENTS[agent];
  return Boolean(launch.prompt || launch.taskIsNote);
}

/** Whether `agent` is launched at a permission level the person picks. The blank terminal takes none. */
export function agentTakesPermission(agent: CodingAgentId): boolean {
  return CODING_AGENTS[agent].launch.permission !== undefined;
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
