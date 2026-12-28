import type { ChipSelectOption } from '@oppenheimer/design-system-web';
import {
  type HostEntity,
  type ProjectEntity,
  type RepositoryEntity,
  repositoryKey,
  shortName,
  type TaskEntity,
} from '@oppenheimer/frontend-consumer';
import { HOST_HOME, type StartTaskSessionVariables } from '@oppenheimer/frontend-consumer/react';
import { effortChoiceFor, type LiveEdit } from '@oppenheimer/frontend-web';
import {
  CODING_AGENTS,
  type CodingAgentId,
  DEFAULT_SESSION_PERMISSION,
  isCodingAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_PLACES,
  type AutomationPlace,
  isVendorPlace,
} from '@oppenheimer/shared/automations';
import { defaultModelFor, takesTask } from './agent-options';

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
   * where the model offers it (`effortChoiceFor`), so a pick left from another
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
 * The repository chip's value for "Folder on host" (`repository: null`): a
 * folder session on the host, in the folder picked (`folder`), else the
 * host's home, as Open terminal starts. A cloud starts from a repository.
 */
export const NO_REPOSITORY = 'none';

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

/** The workspace's repositories beyond the project's: still being read, or a read failed. */
export type RepositoriesStatus = 'loading' | 'failed' | null;

/** Where the reads behind the reachable repositories stand: a failure outranks a pending read. */
export function repositoriesStatusOf(
  reads: readonly { error: unknown; isPending: boolean }[],
): RepositoriesStatus {
  if (reads.some((read) => read.error)) return 'failed';
  return reads.some((read) => read.isPending) ? 'loading' : null;
}

/** The value of the status row `repositoryChipOptions` adds; disabled, so never picked. */
const REPOSITORIES_STATUS = 'repositories-status';

/**
 * The repository chip's rows: "No repository" (offered only where the host runs
 * the session), the repositories, then a disabled row saying the rest are
 * loading or failed, under the ones already listed so those stay pickable.
 */
export function repositoryChipOptions({
  repositories,
  term = '',
  status,
  hostRuns,
  t,
}: {
  repositories: readonly StartRepository[];
  /** The typed search: the chip hands it to the API, so the rows it keeps are narrowed here. */
  term?: string;
  status: RepositoriesStatus;
  hostRuns: boolean;
  t: (key: RepositoryChipCopyKey) => string;
}): ChipSelectOption[] {
  return [
    {
      value: NO_REPOSITORY,
      label: t('tasks.start.noRepository'),
      description: t('tasks.start.noRepositoryDesc'),
      disabled: !hostRuns,
    },
    ...repositories
      .filter((row) => row.fullName.toLowerCase().includes(term.trim().toLowerCase()))
      .map((row) => ({
        value: row.key,
        label: shortName(row.fullName),
        description: `${row.fullName} · ${row.baseBranch}`,
        mono: true,
      })),
    ...(status
      ? [
          {
            value: REPOSITORIES_STATUS,
            label: t(
              status === 'loading'
                ? 'tasks.start.repositoriesLoading'
                : 'tasks.start.repositoriesFailed',
            ),
            disabled: true,
          },
        ]
      : []),
  ];
}

type RepositoryChipCopyKey =
  | 'tasks.start.noRepository'
  | 'tasks.start.noRepositoryDesc'
  | 'tasks.start.repositoriesLoading'
  | 'tasks.start.repositoriesFailed';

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
  const inCloud = rule.host !== 'runs';
  const hold: StartHold | null =
    rule.host !== null && !hasHosts
      ? 'host'
      : inCloud && promptEmpty
        ? 'task'
        : inCloud && noRepository
          ? 'repository'
          : noRepository && !folderPicked && hostOnline === false
            ? 'home'
            : null;
  return { hold, queues: hold === null && rule.host !== null && hostOnline === false };
}

function asPlace(value: string): StartPlace | null {
  return (AUTOMATION_PLACES as readonly string[]).includes(value) ? (value as StartPlace) : null;
}

/** The agent a place runs: its own where it names one, else whatever was picked. */
export function agentFor(place: StartPlace, agent: CodingAgentId): CodingAgentId {
  const own = AUTOMATION_PLACE_RULES[place].agent;
  return own && isCodingAgentId(own) ? own : agent;
}

/**
 * The places as the Where chip lists them, from `AUTOMATION_PLACES`: a
 * vendor's is offered once the reader holds a key for it.
 */
export function placeOptions(
  t: (key: PlaceCopyKey) => string,
  connected: (provider: AutomationPlace) => boolean,
) {
  return AUTOMATION_PLACES.map((place) => {
    const copy = PLACE_COPY[place];
    const ready = !isVendorPlace(place) || connected(place);
    return {
      value: place,
      label: t(copy.label),
      disabled: !ready,
      description: t(ready ? copy.description : copy.connect),
    };
  });
}

const PLACE_COPY = {
  host: {
    label: 'tasks.start.placeHost',
    description: 'tasks.start.placeHostDesc',
    connect: 'tasks.start.placeHostDesc',
  },
  'claude-cloud': {
    label: 'tasks.start.placeClaudeCloud',
    description: 'tasks.start.placeClaudeCloudDesc',
    connect: 'tasks.start.placeClaudeCloudDesc',
  },
  cursor: {
    label: 'tasks.start.placeCursor',
    description: 'tasks.start.placeCursorDesc',
    connect: 'tasks.start.placeCursorConnect',
  },
} as const satisfies Record<AutomationPlace, Record<'label' | 'description' | 'connect', string>>;

type PlaceCopyKey =
  (typeof PLACE_COPY)[AutomationPlace][keyof (typeof PLACE_COPY)[AutomationPlace]];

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
    project?.defaultAgent && takesTask(project.defaultAgent) ? project.defaultAgent : 'claude-code';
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
 * What a launch being filled in keeps when its defaults change (a host sleeps,
 * a bot renames the task): once anything was edited, every field stays as
 * shown, since they are one choice (a folder is a host's, a model an agent's)
 * and what starts must be what was read. Untouched, it follows.
 */
export function startHolds({ shown, edited }: LiveEdit<StartSessionValues>) {
  const names = Object.keys(shown) as (keyof StartSessionValues)[];
  return names.some(edited) ? names : [];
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
  const agent = agentFor(values.place, values.agent);
  const cloud = rule.host === 'starts';
  const common = {
    hostId: values.hostId,
    agent,
    launch: cloud ? { model: values.model } : hostLaunch(agent, values),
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

/** A session the host runs: the model, the permission level where the agent takes one, the effort where the model does. */
function hostLaunch(
  agent: CodingAgentId,
  values: Pick<StartSessionValues, 'model' | 'permission' | 'effort'>,
) {
  const effort = effortChoiceFor(agent, values.model, values.effort ?? undefined);
  return {
    model: values.model,
    ...(takesPermission(agent) ? { permission: values.permission } : {}),
    ...(effort?.chosen ? { effort: effort.value } : {}),
  };
}

/** Whether the agent takes a permission level: the menu is drawn, and the level sent, only then. */
export function takesPermission(agent: CodingAgentId): boolean {
  return CODING_AGENTS[agent].launch.permission !== undefined;
}

export function asAgent(value: string): CodingAgentId | null {
  return isCodingAgentId(value) ? value : null;
}

/** The place chip's value for a place and, where it takes one, the host. */
export function whereValue(place: StartPlace, hostId: string | null): string {
  return AUTOMATION_PLACE_RULES[place].host === null || !hostId ? place : `${place}:${hostId}`;
}

/** The place and host a place chip's value names; null for one that names no place. */
export function parseWhere(value: string): { place: StartPlace; hostId: string | null } | null {
  const at = value.indexOf(':');
  const place = asPlace(at === -1 ? value : value.slice(0, at));
  if (!place) return null;
  return { place, hostId: at === -1 ? null : value.slice(at + 1) };
}

/**
 * The place chip's rows, New session's one chip for the host and where on it:
 * a place that needs a host is a row per host ("Mac-Studio" on it, "Mac-Studio ·
 * Claude Code cloud" for a cloud it starts), each
 * with what that host says for the place (its presence, or for a cloud it
 * starts the claude.ai account); a place with none (Cursor's cloud) is one row.
 * A row is disabled when its place or its host cannot start it.
 */
export function whereChipOptions({
  places,
  hosts,
  cloudHosts,
}: {
  places: readonly ChipSelectOption[];
  hosts: readonly ChipSelectOption[];
  cloudHosts: readonly ChipSelectOption[];
}): ChipSelectOption[] {
  return places.flatMap((option) => {
    const place = asPlace(option.value);
    if (!place) return [];
    const rule = AUTOMATION_PLACE_RULES[place];
    if (rule.host === null) return [{ ...option, value: whereValue(place, null) }];
    return (rule.host === 'starts' ? cloudHosts : hosts).map((host) => ({
      value: whereValue(place, host.value),
      // On a host the host is the place; a cloud says whose host starts it.
      label: rule.host === 'runs' ? host.label : `${host.label} · ${option.label}`,
      keywords: [option.label, option.description].filter(Boolean).join(' '),
      description: host.description,
      disabled: Boolean(option.disabled || host.disabled),
    }));
  });
}
