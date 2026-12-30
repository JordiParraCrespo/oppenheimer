import {
  agentTakesPermission,
  type CodingAgentId,
  defaultModelFor,
  HOST_CLOUD_AGENT_IDS,
  isHostCloudAgent,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import type { CloudAgentProviderId } from '@oppenheimer/shared/schemas/cloud-agent';
import { MAX_SESSION_CHECKOUTS, type SessionPlace } from '@oppenheimer/shared/schemas/session';
import { repositoryKey } from '../../installations/repository-key';
import type { ProjectEntity } from '../../projects/project.entity';

/** A repository picked for a session: its key (`repositoryKey`), and the branch it is checked out from. */
export interface PickedRepository {
  id: string;
  branch: string;
}

/** An environment picked on one host: its id, and its name for the picker. */
export interface CodexEnvironmentPick {
  hostId: string;
  id: string;
  label: string;
}

/** What a new session is set to, as the person fills it in, in any client. */
export interface SessionDraft {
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
  scope: PickedRepository[];
  /** A folder session's folder, absolute on the host. */
  folder: string | null;
  agent: CodingAgentId;
  model: string | null;
  permission: SessionPermission;
  /**
   * The effort picked for each agent, under that CLI's own level names. Empty
   * until somebody picks one: nothing is then sent, and the CLI runs its own
   * default (`toLaunchInput`).
   */
  efforts: EffortPicks;
  /**
   * The Codex environment id picked for a Codex cloud session, with the host it was picked on: it applies only
   * while that host is the one picked (`toCreateInput`), since each host
   * starts tasks on its own ChatGPT account. Changing host falls back to
   * Default without anything clearing it. Null is Default: Codex's default
   * environment, with the repository.
   */
  codexEnvironment: CodexEnvironmentPick | null;
}

/**
 * The agent a host's cloud place falls back to when the engine picked runs in
 * no vendor's cloud: Claude Code, the first that did.
 */
export const DEFAULT_HOST_CLOUD_AGENT = HOST_CLOUD_AGENT_IDS[0];

/**
 * Whether a draft's place is a cloud a host starts — Claude Code's or Codex's
 * — rather than a vendor's the console launches. It runs an agent of
 * `HOST_CLOUD_AGENT_IDS` alone (`createSessionSchema` refuses another there).
 */
export function isHostCloud(place: {
  where: SessionPlace;
  cloudProvider: CloudAgentProviderId | null;
}): boolean {
  return place.where === 'cloud' && place.cloudProvider === null;
}

/**
 * The engine a place takes: in a host's cloud, the engine as it is when it
 * runs in its vendor's cloud (Claude Code, Codex), else Claude Code with its
 * default model; anywhere else, the engine as it is.
 */
export function engineForPlace(
  place: { where: SessionPlace; cloudProvider: CloudAgentProviderId | null },
  engine: { agent: CodingAgentId; model: string | null },
): { agent: CodingAgentId; model: string | null } {
  if (!isHostCloud(place) || isHostCloudAgent(engine.agent)) return engine;
  return engineFor(DEFAULT_HOST_CLOUD_AGENT);
}

/** An agent with its default model. */
export function engineFor(agent: CodingAgentId): { agent: CodingAgentId; model: string | null } {
  return { agent, model: defaultModelFor(agent) };
}

/**
 * The effort level somebody last picked, per agent, as they left it: each
 * agent's levels are its own, and whether a pick applies depends on the
 * model, which `toLaunchInput` checks when the session is sent.
 */
export type EffortPicks = Partial<Record<CodingAgentId, string>>;

/**
 * Whether the draft's session is launched at a permission level the person
 * picks. The blank terminal takes none, nor does a vendor's cloud agent, which
 * runs under the vendor's rules, nor Antigravity in Google's cloud: a remote
 * conversation asks as the account's Remote Agents settings say, and no flag
 * sets them.
 */
export function takesPermission(draft: {
  where?: SessionPlace;
  cloudProvider?: CloudAgentProviderId | null;
  agent: CodingAgentId;
}): boolean {
  if (draft.cloudProvider) return false;
  if (draft.where === 'cloud' && draft.agent === 'antigravity') return false;
  return agentTakesPermission(draft.agent);
}

/** The environment picked on `hostId`, or null when none was. */
export function pickedEnvironment(
  pick: SessionDraft['codexEnvironment'],
  hostId: string | null,
): NonNullable<SessionDraft['codexEnvironment']> | null {
  return pick && pick.hostId === hostId ? pick : null;
}

/**
 * The repository selection capped at `MAX_SESSION_CHECKOUTS`, keeping what was
 * just picked: a row added past the cap takes the place of the oldest ones.
 */
export function capRepositories(next: PickedRepository[]): PickedRepository[] {
  // The picker appends a pick, so the oldest rows are the first ones.
  return next.length <= MAX_SESSION_CHECKOUTS ? next : next.slice(-MAX_SESSION_CHECKOUTS);
}

/**
 * What picking a project sets on the draft: the host from its default when
 * that host is still in the list, the first default repository with its
 * base branch, and the agent with that agent's default model. A default the
 * workspace no longer has is skipped rather than written, so the draft never
 * names a machine that is gone.
 */
export function projectPrefill(
  project: ProjectEntity,
  hostIds: readonly string[],
): Partial<Pick<SessionDraft, 'hostId' | 'scope' | 'agent' | 'model'>> {
  const patch: Partial<Pick<SessionDraft, 'hostId' | 'scope' | 'agent' | 'model'>> = {};
  if (project.defaultHostId && hostIds.includes(project.defaultHostId)) {
    patch.hostId = project.defaultHostId;
  }
  const [first] = project.defaultRepositories;
  if (first) {
    patch.scope = [
      {
        id: repositoryKey({
          installationId: first.installationId,
          githubRepoId: first.githubRepoId,
        }),
        branch: first.baseBranch ?? '',
      },
    ];
  }
  if (project.defaultAgent) {
    patch.agent = project.defaultAgent;
    patch.model = defaultModelFor(project.defaultAgent);
  }
  return patch;
}

/**
 * A pick over a selection carried from the last session: the
 * repositories just added replace it. An untick or a branch change adds none,
 * so it passes through as the picker made it.
 */
export function pickOverCarried(
  current: readonly PickedRepository[],
  next: PickedRepository[],
): PickedRepository[] {
  // Read by id, not by length: past the cap a pick also drops the oldest row.
  const added = next.filter((scope) => !current.some((carried) => carried.id === scope.id));
  return added.length > 0 ? added : next;
}
