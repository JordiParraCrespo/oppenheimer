import {
  type CreateSessionDto,
  createSessionSchema,
  type HostId,
  type ProjectId,
} from '@oppenheimer/shared';
import {
  CODING_AGENT_IDS,
  type CodingAgentId,
  type SessionEffort,
  type SessionPermission,
} from '@oppenheimer/shared/agents';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { planBotSessionLaunch } from '../../domain/sessions/bot-session-launch.policy';

/**
 * How `sessions_start`'s input becomes a session to create: the host (the one
 * named, the project's default, the bot's home
 * host), the repository (the one named, or the project's default) or a folder,
 * the branch it starts from, how the agent is launched (model, effort,
 * permission: everything the composer's foot row offers), and the body the sessions' own schema accepts; or, when one is missing or
 * wrong, the sentence that tells the model what to ask. Pure.
 */

export interface StartSessionInput {
  task: string;
  project_id?: ProjectId;
  repository?: string;
  folder?: string;
  host_id?: HostId;
  agent?: CodingAgentId;
  /** A catalog id or a model's name ("Opus 5.5"); the CLI's own default when omitted. */
  model?: string;
  effort?: SessionEffort;
  /** `auto` when omitted (`BOT_SESSION_PERMISSION`). */
  permission?: SessionPermission;
  /** The branch the session's branch is created from; the repository's base branch when omitted. */
  base_branch?: string;
  name?: string;
  /** Start it hidden from the console's sidebar; shown when omitted. */
  hidden?: boolean;
  /** Subscribe the bot to it; true when omitted. */
  watch?: boolean;
}

export function planSession(
  input: StartSessionInput,
  project: ProjectEntity | null,
  homeHostId: HostId | null,
): { body: CreateSessionDto; hostId: HostId } | { refusal: string } {
  if (!input.folder && !project) {
    return {
      refusal:
        sessionPlaceRefusal(input) ??
        promptText('sessions/tools.plan-session-refusal-give-project-id'),
    };
  }
  const hostId = sessionHostId(input, project, homeHostId);
  if (!hostId) {
    return {
      refusal: promptText('sessions/tools.launch-no-host'),
    };
  }
  if (input.folder && input.base_branch) {
    return {
      refusal: promptText('sessions/tools.launch-folder-takes-no-branch'),
    };
  }
  const picked = input.folder || !project ? null : pickRepository(project, input.repository);
  if (picked && 'reason' in picked) return { refusal: picked.reason };
  const agent = sessionAgentOf(input, project);
  const launch = planBotSessionLaunch(agent, input);
  if ('refusal' in launch) return { refusal: launch.refusal };
  const checkout =
    picked && input.base_branch ? { ...picked, baseBranch: input.base_branch } : picked;
  const parsed = createSessionSchema.safeParse({
    hostId,
    agent,
    projectId: project?.id,
    name: input.name,
    prompt: input.task,
    launch: launch.launch,
    ...(input.hidden ? { hidden: true } : {}),
    ...(input.folder
      ? { folder: input.folder }
      : { checkouts: [checkout], cwdGithubRepoId: checkout?.githubRepoId }),
  });
  return parsedPlan(parsed, hostId, promptText('sessions/tools.plan-session'));
}

function parsedPlan(
  parsed: ReturnType<typeof createSessionSchema.safeParse>,
  hostId: HostId,
  check: string,
): { body: CreateSessionDto; hostId: HostId } | { refusal: string } {
  if (!parsed.success) return { refusal: invalidBodyRefusal(parsed.error.issues, check) };
  return { body: parsed.data, hostId };
}

/** Why a body the sessions' schema rejected was not started, naming each field as the tool's input does. */
export function invalidBodyRefusal(
  issues: readonly { path: readonly PropertyKey[] }[],
  check: string,
): string {
  const fields = issues.map((issue) => toolField(issue.path.map(String).join('.')));
  return promptText('sessions/tools.invalid-body-refusal', {
    value: [...new Set(fields)].join(', '),
    check,
  });
}

/**
 * The session body's fields that `sessions_start`'s input names otherwise, so
 * a refusal names the field the model wrote: it never sees `prompt`.
 */
const TOOL_FIELD_OF: Readonly<Record<string, keyof StartSessionInput>> = {
  prompt: 'task',
  hostId: 'host_id',
  projectId: 'project_id',
  'checkouts.0.baseBranch': 'base_branch',
};

/** A rejected field of the session's body, as the tool's input names it. */
function toolField(path: string): string {
  return TOOL_FIELD_OF[path] ?? (path || 'input');
}

/** The host a `sessions_start` call runs on: the one named, the project's default, the home host. */
export function sessionHostId(
  input: Pick<StartSessionInput, 'host_id'>,
  project: ProjectEntity | null,
  homeHostId: HostId | null,
): HostId | null {
  return input.host_id ?? project?.defaultHostId ?? homeHostId;
}

/** Why the launch a `sessions_start` call asks for cannot start, or null when the agent takes it. */
export function sessionLaunchRefusal(
  input: StartSessionInput,
  project: ProjectEntity | null,
): string | null {
  const launch = planBotSessionLaunch(sessionAgentOf(input, project), input);
  return 'refusal' in launch ? launch.refusal : null;
}

/**
 * Why a `sessions_start` call names nowhere to work (no project_id and no
 * folder), or null when it names one. Read off the input alone, so it holds
 * before any card and before any lookup: no project is ever picked for the
 * call, and the words tell the model how to call again in the same turn.
 */
export function sessionPlaceRefusal(
  input: Pick<StartSessionInput, 'project_id' | 'folder' | 'repository'>,
): string | null {
  if (input.project_id || input.folder) return null;
  return input.repository
    ? promptText('sessions/tools.plan-session-refusal-repository-needs-project', {
        repository: input.repository,
      })
    : promptText('sessions/tools.plan-session-refusal-give-project-id');
}

/** The agent a `sessions_start` call runs: the one named, the project's default, Claude Code. */
export function sessionAgentOf(
  input: Pick<StartSessionInput, 'agent'>,
  project: ProjectEntity | null,
): CodingAgentId {
  const id = input.agent ?? project?.defaultAgent;
  return CODING_AGENT_IDS.find((known) => known === id) ?? 'claude-code';
}

/** The repository a call names, or the project's default; null when it has none. */
export function repositoryOf(project: ProjectEntity, name: string | undefined): string | null {
  const repositories = project.repositories;
  const chosen = name
    ? repositories.find((repo) => repo.repositoryFullName.toLowerCase() === name.toLowerCase())
    : (repositories.find((repo) => repo.isDefault) ?? repositories[0]);
  return chosen?.repositoryFullName ?? null;
}

/** The project's repository to check out: the one named, or its default. */
export function pickRepository(
  project: ProjectEntity,
  name: string | undefined,
): { installationId: string; githubRepoId: number; baseBranch: string } | { reason: string } {
  const repositories = project.repositories;
  const chosen = name
    ? repositories.find((repo) => repo.repositoryFullName.toLowerCase() === name.toLowerCase())
    : (repositories.find((repo) => repo.isDefault) ?? repositories[0]);
  if (!chosen) {
    const names = repositories.map((repo) => repo.repositoryFullName).join(', ') || 'none';
    return {
      reason: name
        ? promptText('sessions/tools.project-lacks-repository', {
            name,
            names,
          })
        : promptText('sessions/tools.project-has-no-repository'),
    };
  }
  return {
    installationId: chosen.installationId,
    githubRepoId: Number(chosen.githubRepoId),
    baseBranch: chosen.baseBranch,
  };
}
