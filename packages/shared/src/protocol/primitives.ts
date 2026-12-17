import { z } from 'zod/v4';
import {
  CODING_AGENT_IDS,
  CODING_AGENTS,
  SESSION_EFFORTS,
  SESSION_PERMISSIONS,
} from '../agents/catalog.js';
import { loginUrlPattern } from '../agents/login.js';
import {
  CLOUD_SESSION_ID_PATTERN,
  FIELD_BOUNDS,
  fitsPromptBound,
  HOST_PLATFORMS,
  PRINTABLE_PATTERN,
} from '../schemas/primitives.js';

/**
 * The pieces more than one message is built from. Nothing here is a message:
 * every message lives in `./messages.ts` and carries a `type` discriminator.
 *
 * The bounds come from `../schemas/primitives`, so a length written down for a
 * DTO is the same length on the wire. The schema *objects* cannot be shared —
 * this module is built on `zod/v4` so the JSON Schema emitter can read it, the
 * DTOs on classic `zod` — and `src/__tests__/cross-version-primitives.spec.ts`
 * is what holds the two in step until the package is on one Zod line.
 */

/** A control-plane id. Every table in the design has a UUID primary key. */
export const sessionIdSchema = z.uuid();
export const checkoutIdSchema = z.uuid();

/**
 * Every command is idempotent by session id and command id, because a reconnect
 * may redeliver it.
 */
export const commandIdSchema = z.uuid();

/**
 * An **attachment** is one PTY on one window for one browser connection. It is
 * the unit of streaming, of flow control and of resize, and it is what a binary
 * frame's 4-byte big-endian prefix names — hence the range.
 */
export const attachmentIdSchema = z.number().int().min(0).max(0xffffffff);

/** A tmux window index. Tabs are tmux windows, so a ticket authorises one window. */
export const windowIndexSchema = z.number().int().min(0);

/**
 * An absolute path on a host (macOS or Linux). Only the shape is checked here;
 * what is at the path is the runner's to find out, on the machine that has it.
 */
export const hostPathSchema = z
  .string()
  .min(FIELD_BOUNDS.hostPath.min)
  .max(FIELD_BOUNDS.hostPath.max)
  .regex(/^\/[^\0]*$/);

/** GitHub's own numeric repository id. */
export const githubRepoIdSchema = z.number().int().positive();

export const protocolAgentSchema = z.enum(CODING_AGENT_IDS);

/**
 * A coding agent a session can start beside its own, in a window of its
 * worktree (`session.window.open`): every catalog agent but `shell`, which is
 * what a window without one already is.
 */
export const windowAgentSchema = protocolAgentSchema.exclude(['shell']);

/**
 * How the agent is started, as the host receives it.
 *
 * **Structured, never argv.** The control plane says which of the product's
 * three permission levels and which of the CLI's effort levels somebody chose;
 * the host is what turns that into a command line, from the same catalog this
 * schema takes its unions from. A control plane that sent argv would be dictating a command
 * to run on somebody's laptop, and the runner would have nothing left to check
 * — so the mapping stays on the machine that executes it.
 *
 * `permission` is present exactly when the agent has approvals: the control
 * plane fills an absent level in as `ask` for every such agent before it
 * records the session, so by the time a launch reaches a host the choice has
 * been made. An agent the catalog gives no approvals (the blank terminal) gets
 * no level at all, rather than one carried over from the last agent picked.
 */
export const launchOptionsSchema = z.object({
  model: z.string().min(1).max(128).optional(),
  permission: z.enum(SESSION_PERMISSIONS).optional(),
  /**
   * A name from the union of every level any CLI takes, which is a vocabulary
   * and not a list of what is legal here: only a level the session's model
   * offers is spelled, and the runner drops any other rather than forward it.
   * Absent is the CLI's own default.
   */
  effort: z.enum(SESSION_EFFORTS).optional(),
  /**
   * The name the agent's own conversation takes, so the transcript it keeps can
   * be reopened later. The control plane sends the session's id, which is the
   * one name both sides already agree on; an agent whose CLI cannot be told an
   * id ignores it.
   *
   * `resume` reopens that conversation instead of starting one, and carries no
   * first task — the conversation already holds it.
   */
  conversation: z.string().uuid().optional(),
  resume: z.boolean().optional(),
  /**
   * A Claude Code cloud session to continue here: the agent starts with its
   * branch and history (the catalog's `launch.teleport`) rather than a new
   * conversation, so it is sent with no `conversation` and no first task.
   * Sent only to a runner whose `hello` named `session.teleport`; an older
   * one would drop it and start an empty conversation.
   */
  teleport: z.string().regex(CLOUD_SESSION_ID_PATTERN).optional(),
  /**
   * The vendor's remote project a cloud session's conversation starts in (the
   * catalog's `launch.remote`: `agy --remote-agent --project <project>`), sent
   * with `cloud` for Antigravity, to a runner whose `hello` named
   * `session.cloud.antigravity`. `project` is the session's project's name at
   * the create, bounded as a project's name is.
   */
  remote: z.object({ project: z.string().min(1).max(FIELD_BOUNDS.displayName.max) }).optional(),
});

export type LaunchOptions = z.infer<typeof launchOptionsSchema>;

/**
 * Who a session's commits are by: the name the session's creator goes by,
 * and their e-mail only once it is verified. Printable, since the runner
 * hands both to git through the session's environment.
 */
export const gitAuthorSchema = z.object({
  name: z.string().min(1).max(FIELD_BOUNDS.displayName.max).regex(PRINTABLE_PATTERN),
  email: z.email().max(254).optional(),
});

export type GitAuthor = z.infer<typeof gitAuthorSchema>;

/**
 * The first task, bounded by the same rule the DTO is bounded by: 2 KB of
 * UTF-8, which is what the event log can actually keep (its payloads are capped
 * at 8 KiB of serialized JSON).
 */
export const promptTextSchema = z
  .string()
  .min(FIELD_BOUNDS.prompt.min)
  // Documentable upper bound, then the rule; see the DTO schema's note.
  .max(FIELD_BOUNDS.prompt.maxBytes)
  .refine(fitsPromptBound);

/**
 * Every catalog login target, as one anchored expression.
 *
 * Derived from the catalog's hosts rather than restated, so a new agent's
 * vendor is admitted by adding it there and nowhere else. Built from the
 * de-duplicated host list, not by or-ing each agent's pattern: an agent that
 * relays other vendors' logins (OpenCode) adds only the hosts that are new, and
 * every alternative is a host compared whole, so the widest this can get is the
 * set of hosts some agent actually prints.
 */
const ANY_VENDOR_LOGIN_URL = new RegExp(
  loginUrlPattern(Object.values(CODING_AGENTS).flatMap((agent) => agent.loginTargets ?? [])),
);

/** Each agent's own login check, for narrowing a reported URL to its vendor. */
const AGENT_LOGIN_URL = new Map(
  Object.values(CODING_AGENTS).flatMap((agent) =>
    agent.loginTargets
      ? [[agent.id, new RegExp(loginUrlPattern(agent.loginTargets))] as const]
      : [],
  ),
);

/** A git ref or a slug — a short, non-empty, path-safe string on the wire. */
export const gitRefSchema = z.string().min(FIELD_BOUNDS.gitRef.min).max(FIELD_BOUNDS.gitRef.max);

/** A full git object id, SHA-1 or SHA-256, as `git rev-parse` prints it. */
export const commitIdSchema = z.string().regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/);

/**
 * A Codex cloud environment's id, as ChatGPT's Codex Cloud settings show it
 * (`asenvcfg_…`). Printable text only.
 */
export const codexEnvironmentRefSchema = z
  .string()
  .trim()
  .min(FIELD_BOUNDS.codexEnvironment.min)
  .max(FIELD_BOUNDS.codexEnvironment.max)
  .regex(PRINTABLE_PATTERN);

/**
 * The protocol range a runner speaks. The control plane reconciles against it at
 * hello rather than assuming the version it shipped.
 */
export const protocolRangeSchema = z.object({
  min: z.number().int().min(1),
  max: z.number().int().min(1),
});

/**
 * One probed executable. The wire half of `hostToolSchema` in
 * `../schemas/primitives`; see there for why `path` absent means "not found" and
 * why an agent is just a tool.
 */
export const hostToolSchema = z.object({
  name: z.string(),
  path: z.string().optional(),
  version: z.string().optional(),
  required: z.boolean(),
});

/**
 * What the runner last saw about the machine — the wire half of
 * `hostFactsSchema` in `../schemas/primitives`, which registration uses.
 *
 * Both mirror `Facts` in `apps/runner/internal/host/domain/facts.go` verbatim,
 * because the runner marshals that struct whole into both `POST /hosts/register`
 * and this link. Keep the two identical; the conformance spec fails otherwise.
 */
export const hostFactsSchema = z.object({
  platform: z.enum(HOST_PLATFORMS),
  osVersion: z.string().optional(),
  arch: z.string(),
  hostname: z.string(),
  user: z.string(),
  home: z.string(),
  root: z.boolean(),
  /** `null` when the Go slice was nil, normalised so consumers never branch on it. */
  tools: z
    .array(hostToolSchema)
    .nullable()
    .transform((tools) => tools ?? []),
  workspacePath: z.string(),
  diskFreeBytes: z.number().int().min(0),
  cpus: z.number().int().min(1).optional(),
  runnerVersion: z.string(),
  osName: z.string().max(80).optional(),
  kernelVersion: z.string().max(64).optional(),
  cpuModel: z.string().max(128).optional(),
  memoryTotalBytes: z.number().int().min(1).optional(),
  diskTotalBytes: z.number().int().min(1).optional(),
  virtualization: z.string().max(24).optional(),
  cloudProvider: z.string().max(24).optional(),
  timezone: z.string().max(64).optional(),
  bootedAt: z.iso.datetime({ offset: true }).optional(),
  serviceManager: z.string().max(16).optional(),
  /**
   * The claude.ai account the host's `claude` is signed in as (its email): the
   * account a Claude Code cloud session started there runs on. Omitted when it
   * is not signed in, and by runners before it.
   */
  claudeAccount: z.string().max(320).optional(),
});

/**
 * The **agent observation** vocabulary — the middle of the design's three state
 * vocabularies. These are inputs reported as events, never a session state:
 * `done` folds in with `idle` as "ready for a prompt" and `unknown` counts as
 * not-ready, which is what makes a launch look stuck.
 */
export const OBSERVED_AGENT_STATES = ['working', 'blocked', 'idle', 'done', 'unknown'] as const;

export type ObservedAgentState = (typeof OBSERVED_AGENT_STATES)[number];

export const observedAgentStateSchema = z.enum(OBSERVED_AGENT_STATES);

/** The longest install command a missing agent's window names. */
const AGENT_INSTALL_MAX = 256;

/**
 * One tmux window of a session: window 0 is the agent, 1 and up are the
 * plain shells its Terminal tab opens. The snapshot lists them, and so does
 * `session.windows`.
 */
export const sessionWindowSchema = z.object({
  index: windowIndexSchema,
  name: z.string().max(FIELD_BOUNDS.displayName.max).optional(),
  /**
   * Present when the window's agent is not on the host: the window says so
   * and starts the agent once it is installed, and takes no typed text
   * meanwhile. `install` is the command the runner installs it with, absent
   * when the runner installs none. Only `session.windows` carries it.
   */
  agentMissing: z.object({ install: z.string().max(AGENT_INSTALL_MAX).optional() }).optional(),
});

export type SessionWindow = z.infer<typeof sessionWindowSchema>;

/**
 * One session as the host currently holds it: in bulk at hello, per session on
 * every heartbeat.
 *
 * **`loginUrl` is validated against the reporting agent's own login pattern**,
 * not merely as a URL: it is the one field the console turns into a
 * clickable button, and `https://claude.ai.attacker.test/oauth` parses as a
 * perfectly good URL.
 */
export const sessionSnapshotSchema = z
  .object({
    sessionId: sessionIdSchema,
    agent: protocolAgentSchema,
    observed: observedAgentStateSchema,
    /**
     * How long the session has been in `observed`, measured from a **recorded
     * transition** and never from a live probe: it is non-zero only when the
     * observation equals the last recorded one, so a caller with no history
     * cannot fabricate "blocked for five minutes" and move a healthy session
     * into `waiting-on-you`.
     */
    stateSeconds: z.number().int().min(0),
    windows: z.array(sessionWindowSchema),
    /** The agent's own conversation id, once it has one. */
    agentSessionId: z.string().min(1).nullable(),
    /**
     * Hash of the agent's last report. `ready-for-review` versus `idle` is this
     * against the acknowledged hash — "finished and you have not looked" needs no
     * read-receipt table.
     */
    reportHash: z.string().min(1).nullable(),
    /**
     * The vendor login URL the classifier saw.
     *
     * Two checks, on purpose. The `regex` is the union of every catalog pattern,
     * so it **survives emission to JSON Schema** and the generated Go refuses a
     * foreign host exactly where the control plane does. The `superRefine` below
     * narrows it to the *reporting agent's* own vendor, which depends on a
     * sibling field and so can only live in Zod.
     */
    loginUrl: z.string().regex(ANY_VENDOR_LOGIN_URL).nullable(),
  })
  .superRefine((snapshot, ctx) => {
    if (snapshot.loginUrl === null) return;
    // An entry with no login targets (the plain shell) reports no login at all.
    const pattern = AGENT_LOGIN_URL.get(snapshot.agent);
    if (!pattern?.test(snapshot.loginUrl)) {
      ctx.addIssue({ code: 'custom', path: ['loginUrl'] });
    }
  });

export type SessionSnapshot = z.infer<typeof sessionSnapshotSchema>;

/**
 * Name everything the emitter would otherwise reuse anonymously.
 *
 * `reused: 'ref'` lifts any schema used more than once into `$defs`, and without
 * ids those become `__schema0`, `__schema1`, … — which is what the Go generator
 * would name the types it produces. Naming them here is the difference between
 * `SessionSnapshot` and `Schema0` on the other side of the contract.
 */
for (const [id, schema] of [
  ['sessionSnapshot', sessionSnapshotSchema],
  ['hostFacts', hostFactsSchema],
  ['hostTool', hostToolSchema],
  ['codingAgentId', protocolAgentSchema],
  ['observedAgentState', observedAgentStateSchema],
  ['sessionId', sessionIdSchema],
  ['checkoutId', checkoutIdSchema],
  ['commandId', commandIdSchema],
  ['attachmentId', attachmentIdSchema],
  ['windowIndex', windowIndexSchema],
  ['window', sessionWindowSchema],
  ['githubRepoId', githubRepoIdSchema],
  ['gitRef', gitRefSchema],
  ['commitId', commitIdSchema],
  ['promptText', promptTextSchema],
  ['hostPath', hostPathSchema],
  ['codexEnvironmentRef', codexEnvironmentRefSchema],
] as const) {
  z.globalRegistry.add(schema, { id });
}
