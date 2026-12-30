import {
  agentTakesTask,
  type CodingAgentId,
  DEFAULT_SESSION_PERMISSION,
  defaultModelFor,
  isCodingAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  type AutomationPlace,
  isVendorPlace,
} from '@oppenheimer/shared/automations';
import type { HostEntity } from '../hosts/host.entity';
import { type RepositoryEntity, repositoryKey } from '../installations';
import type { ProjectEntity } from '../projects/project.entity';
import { toLaunchInput } from '../sessions/launch/launch-input';
import { HOST_HOME, type StartTaskSessionVariables } from './start-task-session';
import type { TaskEntity } from './task.entity';

/**
 * Where the session runs: on the host, in Claude Code's cloud started from
 * the host, or in Cursor's cloud with no host — the places an automation's
 * runs take too (`AUTOMATION_PLACES`).
 */
export type StartPlace = AutomationPlace;

/** The Start session dialog's choices. */
export interface StartSessionValues {
  prompt: string;
  /** The picked repository's key (`repositoryKey`); null starts on a host with none, in its home. */
  repository: string | null;
  place: StartPlace;
  /** The host it runs on or starts from; unread at a vendor. */
  hostId: string;
  agent: CodingAgentId;
  /** At a vendor, one of the vendor's models; null is the vendor's own pick. */
  model: string | null;
  /** What the agent may do on the host without asking, as New session's menu; sent where the agent takes one. */
  permission: SessionPermission;
  /**
   * The effort the slider was moved to; null is the model's own. Sent only
   * where the model offers it (`toLaunchInput`), so a pick left from another
   * model is not.
   */
  effort: SessionEffort | null;
  /** The branch the worktree starts from; null is the repository's base branch. */
  branch: string | null;
  /** With no repository, the folder on the host it opens in, absolute; null is the host's home. */
  folder: string | null;
}

/** The body Start session sends, without what the dialog itself adds. */
export type StartSessionBody =
  | Pick<Extract<StartTaskSessionVariables, { session: unknown }>, 'session'>
  | Pick<Extract<StartTaskSessionVariables, { cloud: unknown }>, 'cloud'>;

/**
 * A repository the session can start from: the project's, on the base branch
 * the project set, or any other the workspace's GitHub installations reach, on
 * its default branch.
 */
export interface StartRepository {
  /** `repositoryKey` of the pair, the chip's value. */
  key: string;
  installationId: string;
  githubRepoId: number;
  fullName: string;
  baseBranch: string;
}

/**
 * The repositories the chip offers: the project's first, in its order, then
 * every other one the installations reach, by name. A project repository the
 * installations also list is offered once, as the project's.
 */
export function startRepositories(
  project: ProjectEntity,
  reachable: readonly { repository: RepositoryEntity; installationId: string }[],
): StartRepository[] {
  const own: StartRepository[] = project.repositories.map((row) => ({
    key: repositoryKey(row),
    installationId: row.installationId,
    githubRepoId: Number(row.githubRepoId),
    fullName: row.fullName,
    baseBranch: row.baseBranch,
  }));
  const taken = new Set(own.map((row) => row.key));
  const others = reachable
    .map(({ repository, installationId }) => ({
      key: repositoryKey({ installationId, githubRepoId: repository.githubRepoId }),
      installationId,
      githubRepoId: repository.githubRepoId,
      fullName: repository.fullName,
      baseBranch: repository.defaultBranch,
    }))
    .filter((row) => !taken.has(row.key))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
  return [...own, ...others];
}

/** What holds the start: a cloud's missing task or repository, a host that must name its home, no hosts. */
export type StartHold = 'task' | 'repository' | 'home' | 'host';

/**
 * Whether Start session can start now, and how. A cloud starts on a task,
 * from a repository. A host session with no repository needs its host
 * online to say where home is; any other host session to an offline host is
 * queued until the host is back.
 */
export function startReadiness({
  place,
  promptEmpty,
  noRepository,
  folderPicked = false,
  hasHosts,
  hostOnline,
}: {
  place: StartPlace;
  promptEmpty: boolean;
  noRepository: boolean;
  /** With no repository, a folder was picked: the host need not be asked where home is. */
  folderPicked?: boolean;
  hasHosts: boolean;
  /** The picked host's presence; null when none is picked. */
  hostOnline: boolean | null;
}): { hold: StartHold | null; queues: boolean } {
  const rule = AUTOMATION_PLACE_RULES[place];
  const holdOf = (): StartHold | null => {
    if (rule.host !== null && !hasHosts) return 'host';
    if (rule.host !== 'runs') {
      if (promptEmpty) return 'task';
      return noRepository ? 'repository' : null;
    }
    return noRepository && !folderPicked && hostOnline === false ? 'home' : null;
  };
  const hold = holdOf();
  return { hold, queues: hold === null && rule.host !== null && hostOnline === false };
}

/** The agent a place runs: its own where it names one, else whatever was picked. */
export function placeAgentFor(place: StartPlace, agent: CodingAgentId): CodingAgentId {
  const own = AUTOMATION_PLACE_RULES[place].agent;
  return own && isCodingAgentId(own) ? own : agent;
}

/**
 * What the dialog opens with: the task's title and notes as the prompt, and the
 * project's defaults — its first default repository (no repository when it
 * has none), its host while the
 * workspace still has it (else an online one), its agent with that agent's
 * default model.
 */
export function startDefaults(
  task: TaskEntity,
  project: ProjectEntity | undefined,
  hosts: readonly HostEntity[],
): StartSessionValues {
  const repository = project?.defaultRepositories[0] ?? project?.repositories[0];
  const host =
    hosts.find((row) => row.id === project?.defaultHostId) ??
    hosts.find((row) => row.online) ??
    hosts[0];
  // A project's default that takes no task (Muse) is not one this dialog offers.
  const agent =
    project?.defaultAgent && agentTakesTask(project.defaultAgent)
      ? project.defaultAgent
      : 'claude-code';
  return {
    prompt: [task.title, task.notes.trim()].filter(Boolean).join('\n\n'),
    repository: repository ? repositoryKey(repository) : null,
    place: 'host',
    hostId: host?.id ?? '',
    agent,
    model: defaultModelFor(agent),
    permission: DEFAULT_SESSION_PERMISSION,
    effort: null,
    branch: null,
    folder: null,
  };
}

/**
 * The body the choices make, from the one repository picked among
 * `repositories` (`startRepositories`), on the branch picked, else its base
 * branch:
 * - on a host, the launch New session sends: the permission level picked
 *   where the agent takes one, the effort picked where the model offers it
 *   (else the CLI's own); with no repository, a folder session in the
 *   folder picked on the host, else in its home (`HOST_HOME`, which the
 *   start asks the host for);
 * - in Claude Code's cloud, New session's `cloud: true` body from the host,
 *   on a task (the cloud takes no permission level);
 * - at a vendor, `POST /sessions/cloud`'s body, on a task, with no host.
 * Null when the repository is gone, or a cloud place has no task or no
 * repository to start from.
 */
export function toStartSession(
  values: StartSessionValues,
  repositories: readonly StartRepository[],
): StartSessionBody | null {
  const repository = repositories.find((row) => row.key === values.repository);
  if (values.repository !== null && !repository) return null;
  const prompt = values.prompt.trim() || undefined;
  const rule = AUTOMATION_PLACE_RULES[values.place];
  // A place whose host does not run the session (a cloud) starts on a task, from a repository.
  if (rule.host !== 'runs' && (!prompt || !repository)) return null;
  const checkout = repository && {
    installationId: repository.installationId,
    githubRepoId: repository.githubRepoId,
    baseBranch: values.branch ?? repository.baseBranch,
  };
  if (isVendorPlace(values.place) && prompt && checkout) {
    return {
      cloud: {
        provider: values.place,
        checkout,
        prompt,
        ...(values.model ? { model: values.model } : {}),
      },
    };
  }
  const agent = placeAgentFor(values.place, values.agent);
  const cloud = rule.host === 'starts';
  const common = {
    hostId: values.hostId,
    agent,
    launch: cloud
      ? { model: values.model }
      : toLaunchInput({ ...values, agent, efforts: { [agent]: values.effort ?? undefined } }),
    prompt,
  };
  if (!checkout) return { session: { ...common, folder: values.folder ?? HOST_HOME } };
  return {
    session: {
      ...common,
      checkouts: [checkout],
      cwdGithubRepoId: checkout.githubRepoId,
      ...(cloud ? { cloud: true } : {}),
    },
  };
}
