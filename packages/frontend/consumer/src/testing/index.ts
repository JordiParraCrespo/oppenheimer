/**
 * Entities for tests: real instances, every field filled with a value that
 * reads as ordinary, and the fields a test is about given as overrides.
 *
 * A test that builds an entity as an object literal cast through `unknown`
 * keeps passing when the code under test starts reading a field the literal
 * left out, or calls a method the literal does not have; one built here gets
 * the entity's own getters and methods, and the type checks every override.
 */
import {
  AutomationEntity,
  type AutomationEntityProps,
  AutomationRunEntity,
  type AutomationRunEntityProps,
} from '../modules/automations/automation.entity';
import { BotEntity, type BotEntityProps } from '../modules/bots/bot.entity';
import {
  type BotPermissionRule,
  BotPermissionsEntity,
  type BotToolGrant,
  type BotToolGroupSetting,
  type BotToolSetting,
} from '../modules/bots/bot-permissions.entity';
import { ProjectEntity } from '../modules/projects/project.entity';
import {
  SessionCheckoutEntity,
  SessionEntity,
  type SessionEntityProps,
} from '../modules/sessions/session.entity';
import { TaskEntity, type TaskEntityProps } from '../modules/tasks/task.entity';

const CREATED = new Date('2026-01-01T09:00:00Z');

/**
 * A project named by its id, with one default repository per GitHub repo id
 * (`acme/<id>`). The project with id `unassigned` is the unassigned one.
 */
export function projectEntity(id: string, githubRepoIds: string[] = []): ProjectEntity {
  return new ProjectEntity(
    id,
    id,
    id,
    id === 'unassigned',
    null,
    null,
    githubRepoIds.map((githubRepoId) => ({
      id: `${id}-${githubRepoId}`,
      installationId: 'inst',
      githubRepoId,
      fullName: `acme/${githubRepoId}`,
      isDefault: true,
      baseBranch: 'main',
    })),
    CREATED,
    CREATED,
  );
}

/** One repository a session checked out, on the session's own branch. */
export function sessionCheckout(
  overrides: { githubRepoId?: string; repositoryFullName?: string } = {},
): SessionCheckoutEntity {
  const repositoryFullName = overrides.repositoryFullName ?? 'acme/app';
  const githubRepoId = overrides.githubRepoId ?? repositoryFullName;
  return new SessionCheckoutEntity(
    `checkout-${githubRepoId}`,
    'installation-1',
    githubRepoId,
    repositoryFullName,
    repositoryFullName.split('/').at(-1) ?? repositoryFullName,
    'main',
    'feature',
  );
}

/** A session on a host, in its worktree, working. */
export function sessionEntity(overrides: Partial<SessionEntityProps> = {}): SessionEntity {
  const id = overrides.id ?? 'session-1';
  return new SessionEntity({
    id,
    organizationId: 'org-1',
    projectId: 'project-1',
    hostId: 'host-1',
    name: id,
    slug: id,
    agent: 'claude-code',
    launch: { model: null, permission: null, effort: null },
    state: 'working',
    lifecycle: 'open',
    cwdCheckoutId: null,
    checkouts: [],
    stoppedAt: null,
    hints: [],
    createdAt: CREATED,
    place: 'worktree',
    folderPath: null,
    ...overrides,
  });
}

/** A scheduled run of an automation, completed with a session. */
export function automationRunEntity(
  overrides: Partial<AutomationRunEntityProps> = {},
): AutomationRunEntity {
  const id = overrides.id ?? 'run-1';
  return new AutomationRunEntity({
    id,
    automationId: 'automation-1',
    automationName: 'Nightly',
    automationDeleted: false,
    projectId: 'project-1',
    status: 'completed',
    outcome: 'dispatched',
    skipReason: null,
    cause: 'schedule',
    causeSummary: { label: 'Schedule', text: 'Every night', eventType: 'schedule' },
    title: id,
    sessionId: `session-${id}`,
    branch: null,
    revisionNumber: 1,
    agent: 'claude-code',
    model: null,
    hostId: 'host-1',
    createdAt: CREATED,
    startedAt: CREATED,
    endedAt: null,
    durationMs: null,
    turn: null,
    ...overrides,
  });
}

/** An automation with no trigger, whose runs start on a host. */
export function automationEntity(overrides: Partial<AutomationEntityProps> = {}): AutomationEntity {
  const id = overrides.id ?? 'automation-1';
  return new AutomationEntity({
    id,
    projectId: 'project-1',
    name: 'Nightly',
    ownedByMe: true,
    status: 'active',
    pausedAt: null,
    pausedReason: null,
    nextRunAt: null,
    revision: {
      id: `${id}-r1`,
      number: 1,
      place: 'host',
      hostId: 'host-1',
      agent: 'claude-code',
      model: null,
      permission: 'auto',
      effort: null,
      prompt: 'Audit.',
      repositories: [],
      createdAt: CREATED,
    },
    triggers: [],
    overlap: null,
    maxRunsPerHour: null,
    version: 1,
    runCount: 0,
    lastRuns: [],
    createdAt: CREATED,
    updatedAt: CREATED,
    ...overrides,
  });
}

/** An ungrouped bot on its provider's default model, named by its id. */
export function botEntity(overrides: Partial<BotEntityProps> = {}): BotEntity {
  const id = overrides.id ?? 'bot-1';
  return new BotEntity({
    id,
    name: id,
    description: '',
    avatarColor: 'mint',
    groupId: null,
    position: 0,
    homeHostId: null,
    provider: 'anthropic',
    model: null,
    effort: null,
    permission: 'auto',
    learnAutomatically: true,
    createdAt: CREATED,
    updatedAt: CREATED,
    lastActivityAt: CREATED,
    ...overrides,
  });
}

/**
 * What a bot may do on its own: the tools given, each group's choice the one
 * its tools share unless `choices` says another, set by nobody.
 */
export function botPermissionsEntity(
  tools: BotToolSetting[],
  given: {
    choices?: BotToolGroupSetting[];
    rules?: BotPermissionRule[];
    grants?: BotToolGrant[];
  } = {},
): BotPermissionsEntity {
  const choices = [...new Set(tools.map((tool) => tool.group))].map((group) => {
    const decisions = new Set(
      tools.filter((tool) => tool.group === group).map((tool) => tool.decision),
    );
    const [decision] = decisions;
    return { group, decision: decisions.size === 1 && decision ? decision : null, set: null };
  });
  return new BotPermissionsEntity(
    'auto',
    given.choices ?? choices,
    tools,
    given.grants ?? [],
    given.rules ?? [],
  );
}

/** A task a person made, on To do with nothing due, titled and ranked by its id. */
export function taskEntity(overrides: Partial<TaskEntityProps> = {}): TaskEntity {
  const id = overrides.id ?? 'task-1';
  return new TaskEntity({
    id,
    projectId: 'project-1',
    milestoneId: null,
    status: 'todo',
    rank: id,
    title: id,
    notes: '',
    dueDate: null,
    dueTime: null,
    completedAt: null,
    sessions: [],
    createdAt: CREATED,
    updatedAt: CREATED,
    ...overrides,
  });
}

export * from './bot-chat';
