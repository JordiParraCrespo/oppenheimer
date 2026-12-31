import { z } from 'zod';
import { CODING_AGENT_IDS } from '../agents/catalog.js';
import { offsetInstantSchema, uuidSchema } from './scalars.js';

/**
 * The nouns more than one schema spells, defined once.
 *
 * The runner link builds on them too: `../protocol/primitives` clones the ones
 * a message carries, and `src/__tests__/wire-primitives.spec.ts` asserts the two
 * agree. The bare constants are for a rule a schema object cannot carry over.
 *
 * A schema in this folder states the constraint only, never a message: a stated
 * message defeats the translated error map. `ipOrCidrSchema`'s refine is the
 * one that still carries English.
 */

/** Bounds shared with the wire. */
export const FIELD_BOUNDS = {
  /** A host's display name, and the intended name a pairing token carries. */
  hostName: { min: 1, max: 80 },
  /** A project or session display name. */
  displayName: { min: 1, max: 200 },
  /** A git ref: branch names are bounded by what git and the filesystem take. */
  gitRef: { min: 1, max: 255 },
  /**
   * The first task somebody types into the composer.
   *
   * **Bytes, not characters**, because the log measures bytes: `prompt.first`
   * is capped at 2 KB, and every `work_session_event` payload at
   * 8 KiB of serialized JSON. A character bound lets a prompt of four-byte
   * characters pass the route and commit the session, then have its
   * `prompt.first` entry rejected by the log, so nothing records the task.
   */
  prompt: { min: 1, maxBytes: 2 * 1024 },
  /** An absolute path on a host: a folder session's folder, a folder picker's directory. */
  hostPath: { min: 1, max: 4096 },
  /** A Codex cloud environment's id, as ChatGPT Settings → Codex Cloud shows it. */
  codexEnvironment: { min: 1, max: 128 },
} as const;

/** The longest id or alias of a model that a coding agent or a provider is given. */
export const MODEL_ID_MAX = 128;

/** The longest text a runner may report of each fact about its machine. */
export const HOST_FACT_MAX_CHARS = {
  osName: 80,
  kernelVersion: 64,
  cpuModel: 128,
  virtualization: 24,
  cloudProvider: 24,
  timezone: 64,
  serviceManager: 16,
} as const;

/** Printable text: no control characters (a Codex environment's id or label). */
export const PRINTABLE_PATTERN = /^[^\p{Cc}]+$/u;

/**
 * `github_installation.id` — our row, a UUID we minted; GitHub's own ids are
 * numbers it minted. A connect-then-create flow touches both within a minute,
 * so they are never both called `installationId`.
 */
export const installationIdSchema = uuidSchema;

/** GitHub's installation id, as it arrives on the App redirect. */
export const githubInstallationIdSchema = z.number().int().positive();

/** GitHub's repository id. The picker is a live listing, so no row need exist yet. */
export const githubRepoIdSchema = z.number().int().positive();

export const codingAgentSchema = z.enum(CODING_AGENT_IDS);

export const hostNameSchema = z
  .string()
  .trim()
  .min(FIELD_BOUNDS.hostName.min)
  .max(FIELD_BOUNDS.hostName.max);

/** An absolute path on a host (macOS or Linux); what is there is the runner's to check. */
export const hostPathSchema = z
  .string()
  .min(FIELD_BOUNDS.hostPath.min)
  .max(FIELD_BOUNDS.hostPath.max)
  .regex(/^\/[^\0]*$/);

/** A tmux window index: tabs are tmux windows, so an attach ticket names one window. */
export const windowIndexSchema = z.number().int().min(0);

export const displayNameSchema = z
  .string()
  .min(FIELD_BOUNDS.displayName.min)
  .max(FIELD_BOUNDS.displayName.max);

export const gitRefSchema = z.string().min(FIELD_BOUNDS.gitRef.min).max(FIELD_BOUNDS.gitRef.max);

/**
 * A Codex cloud environment's id, as ChatGPT Settings → Codex Cloud shows it:
 * what a Codex cloud session is started in.
 */
export const codexEnvironmentSchema = z
  .string()
  .trim()
  .min(FIELD_BOUNDS.codexEnvironment.min)
  .max(FIELD_BOUNDS.codexEnvironment.max)
  .regex(PRINTABLE_PATTERN);

/**
 * A Claude Code cloud session's id, as claude.ai/code and `claude --teleport`
 * name it. A pattern rather than a schema, so the wire builds its own from it.
 */
export const CLOUD_SESSION_ID_PATTERN = /^session_[A-Za-z0-9]{8,64}$/;

/** How long a prompt is, as the event log counts it: UTF-8 bytes. */
export function promptByteLength(value: string): number {
  let bytes = 0;
  // `for…of` walks code points, so a surrogate pair counts once, as four bytes.
  // Written out rather than `TextEncoder` or `Buffer`: this package is imported
  // by a browser bundle and by Node, and neither global belongs in its types.
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

/**
 * Whether a prompt fits the bound the log keeps. The one statement of the
 * rule: the DTO trims what a person typed and the wire takes the prompt as
 * sent, so they share this rather than a schema.
 */
export function fitsPromptBound(value: string): boolean {
  return promptByteLength(value) <= FIELD_BOUNDS.prompt.maxBytes;
}

/**
 * A session's first task, as typed. Trimmed before it is measured so a body of
 * whitespace is the empty prompt it looks like rather than a one-character one,
 * and measured in bytes so a paragraph of CJK or emoji is refused at the route
 * rather than accepted and then dropped by the log.
 */
export const promptSchema = z
  .string()
  .trim()
  .min(FIELD_BOUNDS.prompt.min)
  // A character is at least one byte, so the byte cap is also a character cap:
  // stating it keeps a `maxLength` in the emitted OpenAPI and JSON Schema,
  // which a `refine` alone does not. It is necessary but not sufficient — the
  // refine below is the rule — and that is the honest shape for a bound the
  // wire measures in bytes.
  .max(FIELD_BOUNDS.prompt.maxBytes)
  // The key names the message for a form's error map; a refine's own issue
  // code (`custom`) says nothing a person could act on.
  .refine(fitsPromptBound, {
    params: { i18nKey: 'validation.tooLong' },
  });

/**
 * The host family, at the granularity the installer and the service manager care
 * about. `unsupported` is a real value the runner sends, not an error: it detects
 * the platform, names it, and the control plane refuses with the supported list.
 */
export const HOST_PLATFORMS = ['macos', 'debian', 'ubuntu', 'linux', 'unsupported'] as const;

export type HostPlatform = (typeof HOST_PLATFORMS)[number];

export const hostPlatformSchema = z.enum(HOST_PLATFORMS);

/**
 * One executable a session depends on, as the runner probed it.
 *
 * `path` absent means it is not on PATH — that is how "looked, not there" is
 * expressed, because Go omits the empty string. An agent is just a probed tool
 * (its catalog `command`), which is why there is no separate agents list:
 * deriving one by name costs a filter and keeps a single source for "what is
 * installed". `name` is a free-form string rather than an enum because the
 * runner owns the probe list and adding a tool to it must not require a
 * control-plane release.
 */
export const hostToolSchema = z.object({
  name: z.string(),
  /** Absolute path, omitted when the tool was not found. */
  path: z.string().optional(),
  /** As the CLI reported it, omitted when unknown. */
  version: z.string().optional(),
  /** Whether its absence stops sessions. `git` and `tmux` are required; agents are not. */
  required: z.boolean(),
});

export type HostToolDto = z.infer<typeof hostToolSchema>;

/**
 * What the runner reports about a machine — **one shape, two arrivals**, and it
 * is the runner's shape verbatim.
 *
 * This mirrors `Facts` in `apps/runner/internal/host/domain/facts.go` key for key
 * and tag for tag, because the runner marshals that struct whole into
 * `POST /hosts/register` and into `hello`/`heartbeat`. The register JSON is the
 * runner's to define; this schema follows it, or a real registration is a 400.
 *
 * Two deliberate loosenings, both so that a truthful runner cannot be refused:
 *
 * - the non-`omitempty` strings accept `''`. Go always emits those keys, and
 *   `workspacePath` genuinely can be empty (`service.go` guards `s.workspace != ""`
 *   before measuring disk), so a `min(1)` here would 400 a truthful host;
 * - `tools` accepts `null`. A nil Go slice marshals to `null`, not `[]`, and the
 *   field has no `omitempty`; it is normalised to an empty array so consumers
 *   never branch on it.
 */
export const hostFactsSchema = z.object({
  platform: hostPlatformSchema,
  /** Omitted when the prober could not determine it. */
  osVersion: z.string().optional(),
  arch: z.string(),
  hostname: z.string(),
  /** The account the runner runs as, and its home. Never root — `root` reports that. */
  user: z.string(),
  home: z.string(),
  /** True is a refusal condition, reported rather than hidden. */
  root: z.boolean(),
  /** A probe result per tool `ProbedTools` in `facts.go` names. */
  tools: z
    .array(hostToolSchema)
    .nullable()
    .transform((tools) => tools ?? []),
  /** Where the work folder (`~/oppenheimer` by default) lives on this host. May be empty before it is chosen. */
  workspacePath: z.string(),
  /** Free bytes on the workspace filesystem. A JSON number; `uint64` in Go. */
  diskFreeBytes: z.number().int().min(0),
  /**
   * Logical CPUs the runner's process can use, for the "32 vCPU" on a host row.
   * Optional because runners before it did not send it, and Go omits it at 0.
   */
  cpus: z.number().int().min(1).optional(),
  runnerVersion: z.string(),
  /**
   * The machine beyond what a session needs, for the host row and a rollout.
   * All optional: runners before them do not send them, and Go omits each one
   * it could not read. `virtualization`, `cloudProvider` and `serviceManager`
   * are the runner's words and stay open strings, so a newer runner's value is
   * kept rather than refused.
   */
  osName: z.string().max(HOST_FACT_MAX_CHARS.osName).optional(),
  kernelVersion: z.string().max(HOST_FACT_MAX_CHARS.kernelVersion).optional(),
  cpuModel: z.string().max(HOST_FACT_MAX_CHARS.cpuModel).optional(),
  memoryTotalBytes: z.number().int().min(1).optional(),
  diskTotalBytes: z.number().int().min(1).optional(),
  virtualization: z.string().max(HOST_FACT_MAX_CHARS.virtualization).optional(),
  cloudProvider: z.string().max(HOST_FACT_MAX_CHARS.cloudProvider).optional(),
  timezone: z.string().max(HOST_FACT_MAX_CHARS.timezone).optional(),
  bootedAt: offsetInstantSchema.optional(),
  serviceManager: z.string().max(HOST_FACT_MAX_CHARS.serviceManager).optional(),
  /**
   * The claude.ai account the host's `claude` is signed in as (its email): the
   * account a Claude Code cloud session started there runs on. Omitted when it
   * is not signed in, and by runners before it.
   */
  claudeAccount: z.string().max(320).optional(),
});

export type HostFactsDto = z.infer<typeof hostFactsSchema>;
