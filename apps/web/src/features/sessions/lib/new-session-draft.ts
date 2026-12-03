import type { RepositoryScope } from '@oppenheimer/design-system-web';
import { rememberedFolder } from '@oppenheimer/frontend-web';
import {
  CODING_AGENTS,
  type CodingAgentId,
  DEFAULT_SESSION_PERMISSION,
  isCodingAgentId,
  SESSION_PERMISSIONS,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import {
  CLOUD_AGENT_PROVIDERS,
  type CloudAgentProviderId,
} from '@oppenheimer/shared/schemas/cloud-agent';
import { SESSION_PLACES, type SessionPlace } from '@oppenheimer/shared/schemas/session';
import { defaultModelFor, type EffortPicks, engineForPlace } from './session-options';

/**
 * What New session has been set to and remembers between visits, every chip
 * included: the permission level opens on `auto` (Claude Code's own default for
 * a session nobody watches line by line) and then on the last level picked, and
 * the repository and branch open on the last ones picked.
 * Nothing here is validated against the lists; the chips do that once their queries answer,
 * when "that host is gone" is a fact rather than a list not yet loaded.
 */
const STORAGE_KEY = 'oppenheimer.new-session.draft';

export interface NewSessionDraft {
  /**
   * Where the session runs: a new worktree of a project's repository, a
   * folder already on the host, or the cloud — Claude Code's or Codex's,
   * which the host starts, or a vendor's the console launches
   * (`cloudProvider`).
   */
  where: SessionPlace;
  /**
   * The vendor a cloud session is launched at, on the reader's key, with no
   * host; null for every session a host runs or starts. While it is set the
   * host, folder, agent and model below are kept as they were, so leaving
   * the vendor puts back the host session it left.
   */
  cloudProvider: CloudAgentProviderId | null;
  /** The vendor's model; null is its own default ("Auto"). */
  cloudModel: string | null;
  /** The body of work the session belongs to; picking one prefills the rest. */
  projectId: string | null;
  hostId: string | null;
  /** Repository row ids and the branch each is checked out from. */
  scope: RepositoryScope[];
  /**
   * Whether a repository or branch chip wrote `scope` this visit. False while it holds
   * what the screen opened on (the last session's, or a project's default), so
   * the first pick replaces that rather than joining it (`pickOverCarried`).
   * Kept on the draft, not the chip, so it outlives the chip's unmount while
   * the place is a folder. Never remembered.
   */
  scopeChosen: boolean;
  /**
   * A folder session's folder, absolute on the host. Remembered per host
   * (`folder-memory.ts`), so switching host switches it to that host's last.
   */
  folder: string | null;
  agent: CodingAgentId;
  model: string | null;
  permission: SessionPermission;
  /**
   * The effort picked for each agent, under that CLI's own level names. Empty
   * until somebody moves the slider: the knob then sits on the model's default
   * and nothing is sent (`effortChoiceFor`).
   */
  efforts: EffortPicks;
  /**
   * The Codex environment id picked for a Codex cloud session in the place
   * chip's Environments pane, with the host it was picked on: it applies only
   * while that host is the one picked (`toCreateInput`), since each host
   * starts tasks on its own ChatGPT account. Changing host falls back to
   * Default without anything clearing it. Null is Default: Codex's default
   * environment, with the repository.
   */
  codexEnvironment: CodexEnvironmentPick | null;
  /**
   * Whether an agent that can run in its vendor's cloud with the session's
   * terminal as its client (`runsRemotely`: Antigravity's Remote Agents) does,
   * in the vendor's remote project named after the session's project. Kept
   * for every agent and sent only for one that can (`toLaunchInput`).
   */
  remoteAgent: boolean;
}

/** An environment picked on one host: its id, and its name for the chip. */
export interface CodexEnvironmentPick {
  hostId: string;
  id: string;
  label: string;
}

const FALLBACK: NewSessionDraft = {
  where: 'worktree',
  cloudProvider: null,
  cloudModel: null,
  projectId: null,
  hostId: null,
  scope: [],
  scopeChosen: false,
  folder: null,
  agent: 'claude-code',
  model: defaultModelFor('claude-code'),
  permission: DEFAULT_SESSION_PERMISSION,
  efforts: {},
  codexEnvironment: null,
  remoteAgent: false,
};

/**
 * What is carried between visits: every chip's last choice. The folder is
 * remembered per host, on its own (`folder-memory.ts`).
 */
type RememberedChoices = Pick<
  NewSessionDraft,
  | 'where'
  | 'cloudProvider'
  | 'cloudModel'
  | 'projectId'
  | 'hostId'
  | 'scope'
  | 'agent'
  | 'model'
  | 'permission'
  | 'efforts'
  | 'codexEnvironment'
  | 'remoteAgent'
>;

/** The fields `rememberDraft` writes out, for the form's subscription to name. */
export const REMEMBERED_FIELDS = [
  'where',
  'cloudProvider',
  'cloudModel',
  'projectId',
  'hostId',
  'scope',
  'agent',
  'model',
  'permission',
  'efforts',
  'codexEnvironment',
  'remoteAgent',
] as const satisfies readonly (keyof RememberedChoices)[];

/**
 * What an address asks the draft to open on, over what was remembered: Settings'
 * **Open terminal** names a folder session on a host, in its home, with the
 * blank terminal (`new-session-search.ts`). A path under `~` cannot be the
 * draft's folder until the host says where its home is, so it opens with none
 * and the folder chip resolves it.
 */
export interface DraftSeed {
  where?: SessionPlace;
  hostId?: string;
  agent?: CodingAgentId;
  /** Absolute, or under `~`. */
  path?: string;
}

/**
 * The draft a visit opens with: the fallback, overlaid with what the last
 * visit remembered, overlaid with what the address asks for.
 */
export function initialDraft(seed: DraftSeed = {}): NewSessionDraft {
  return openDraft(seed).draft;
}

/**
 * The draft a visit opens with and the chips its landing project may still
 * fill, both from one read of the memory, taken before the visit writes to it.
 */
export function openDraft(seed: DraftSeed = {}): {
  draft: NewSessionDraft;
  fillable: readonly ProjectFilled[];
} {
  const stored = rememberedChoices();
  // A model belongs to one agent, so an address naming another agent takes its default.
  const engine =
    seed.agent && seed.agent !== stored.agent
      ? { agent: seed.agent, model: defaultModelFor(seed.agent) }
      : {
          agent: stored.agent ?? FALLBACK.agent,
          model: stored.model ?? (stored.agent ? defaultModelFor(stored.agent) : FALLBACK.model),
        };
  const hostId = seed.hostId ?? stored.hostId ?? FALLBACK.hostId;
  const draft: NewSessionDraft = {
    ...FALLBACK,
    where: seed.where ?? stored.where ?? FALLBACK.where,
    cloudProvider: stored.cloudProvider ?? FALLBACK.cloudProvider,
    cloudModel: stored.cloudModel ?? FALLBACK.cloudModel,
    projectId: stored.projectId ?? FALLBACK.projectId,
    hostId,
    scope: stored.scope ?? FALLBACK.scope,
    folder: seedFolder(seed.path, hostId),
    ...engine,
    permission: stored.permission ?? FALLBACK.permission,
    efforts: stored.efforts ?? FALLBACK.efforts,
    codexEnvironment: stored.codexEnvironment ?? FALLBACK.codexEnvironment,
    remoteAgent: stored.remoteAgent ?? FALLBACK.remoteAgent,
  };
  return { draft: fitHostCloud(draft, seed), fillable: landingFillable(stored) };
}

/**
 * A draft opening on a host's cloud brings an agent that place runs
 * (`engineForPlace`), unless the address names another one: then the address
 * wins and the place falls back to a new worktree.
 */
function fitHostCloud(draft: NewSessionDraft, seed: DraftSeed): NewSessionDraft {
  const engine = engineForPlace(draft, draft);
  if (engine.agent === draft.agent) return draft;
  if (seed.agent) return { ...draft, where: 'worktree' };
  return { ...draft, ...engine };
}

/** An absolute path is the folder; one under `~` waits for the host's home; none takes the host's last. */
function seedFolder(path: string | undefined, hostId: string | null): string | null {
  if (path?.startsWith('/')) return path;
  if (path) return null;
  return hostId ? (rememberedFolder(hostId)?.path ?? null) : null;
}

export function rememberDraft({
  where,
  cloudProvider,
  cloudModel,
  projectId,
  hostId,
  scope,
  agent,
  model,
  permission,
  efforts,
  codexEnvironment,
  remoteAgent,
}: RememberedChoices) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        where,
        cloudProvider,
        cloudModel,
        projectId,
        hostId,
        scope,
        agent,
        model,
        permission,
        efforts,
        codexEnvironment,
        remoteAgent,
      }),
    );
  } catch {
    // Private browsing, a full quota, storage switched off. The screen works
    // exactly as well without the memory.
  }
}

/** What the last visit left in storage, each field checked against the catalog. */
function rememberedChoices(): Partial<RememberedChoices> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const stored = JSON.parse(raw) as Partial<RememberedChoices>;
    const agent = isCodingAgentId(stored.agent) ? stored.agent : undefined;
    return {
      where: SESSION_PLACES.find((place) => place === stored.where),
      // A vendor is only ever picked with the cloud as the place.
      cloudProvider:
        stored.where === 'cloud'
          ? (CLOUD_AGENT_PROVIDERS.find((provider) => provider === stored.cloudProvider) ?? null)
          : null,
      // A vendor's model list moves with its releases: kept as it was, and the
      // vendor refuses one it no longer offers in its own words.
      cloudModel: typeof stored.cloudModel === 'string' ? stored.cloudModel : undefined,
      projectId: typeof stored.projectId === 'string' ? stored.projectId : undefined,
      hostId: typeof stored.hostId === 'string' ? stored.hostId : undefined,
      scope: scopePicks(stored.scope),
      agent,
      // A model is only meaningful for the agent it belongs to.
      model:
        agent && CODING_AGENTS[agent].models.some((model) => model.id === stored.model)
          ? stored.model
          : undefined,
      permission: SESSION_PERMISSIONS.find((level) => level === stored.permission),
      efforts: effortPicks(stored.efforts),
      codexEnvironment: codexEnvironmentPick(stored.codexEnvironment),
      remoteAgent: typeof stored.remoteAgent === 'boolean' ? stored.remoteAgent : undefined,
    };
  } catch {
    // Storage can be unavailable or hold something from an older shape. A draft
    // is a convenience; failing to read one is not worth an error on screen.
    return {};
  }
}

/** A remembered environment pick, or none when storage holds another shape. */
function codexEnvironmentPick(value: unknown): CodexEnvironmentPick | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { hostId, id, label } = value as Partial<CodexEnvironmentPick>;
  return typeof hostId === 'string' && typeof id === 'string' && id && typeof label === 'string'
    ? { hostId, id, label }
    : undefined;
}

/** The chips a project's defaults fill. */
export const PROJECT_FILLED = ['hostId', 'scope', 'agent', 'model'] as const;
export type ProjectFilled = (typeof PROJECT_FILLED)[number];

/**
 * The chips the landing project may still fill: those the last visit left
 * nothing in. On arrival the memory outranks the project, so the screen opens
 * on what was picked last; a project picked on the screen, or named by the
 * address, fills them all. A model belongs to its agent, so it goes with it.
 */
function landingFillable(stored: Partial<RememberedChoices>): readonly ProjectFilled[] {
  const remembers: Record<ProjectFilled, boolean> = {
    hostId: Boolean(stored.hostId),
    scope: Boolean(stored.scope?.length),
    agent: Boolean(stored.agent),
    model: Boolean(stored.agent),
  };
  return PROJECT_FILLED.filter((field) => !remembers[field]);
}

/** A project's defaults, kept to the chips named. */
export function onlyFields<T extends Partial<Record<ProjectFilled, unknown>>>(
  defaults: T,
  fields: readonly ProjectFilled[],
): Partial<T> {
  return Object.fromEntries(
    Object.entries(defaults).filter(([field]) => fields.includes(field as ProjectFilled)),
  ) as Partial<T>;
}

/** The repositories and branches a stored draft holds, each a row id and a branch. */
function scopePicks(stored: unknown): RepositoryScope[] | undefined {
  if (!Array.isArray(stored)) return undefined;
  return stored
    .filter(
      (entry): entry is RepositoryScope =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof entry.id === 'string' &&
        typeof entry.branch === 'string',
    )
    .map(({ id, branch }) => ({ id, branch }));
}

/**
 * The per-agent picks a stored draft holds, as they were left: a string for an
 * agent this build knows. Whether a pick is one of the model's levels is decided
 * when the slider is drawn (`effortChoiceFor`), not here. A draft saved before
 * effort was per agent held one `effort` for all of them; it is not read back,
 * because the same word now names a different level for Claude Code.
 */
function effortPicks(stored: unknown): EffortPicks | undefined {
  if (typeof stored !== 'object' || stored === null) return undefined;
  const picks: EffortPicks = {};
  for (const [agent, level] of Object.entries(stored)) {
    if (isCodingAgentId(agent) && typeof level === 'string') picks[agent] = level;
  }
  return picks;
}
