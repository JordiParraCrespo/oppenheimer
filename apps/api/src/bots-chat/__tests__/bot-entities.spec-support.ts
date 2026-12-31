import type { BotId, ProjectId, SessionId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { BotEntity, type BotProps } from '../../bots/domain/bot.entity';
import { ProjectEntity, type ProjectProps } from '../../projects/domain/project.entity';
import type { ProjectRepositoryProps } from '../../projects/domain/project-repositories.policy';
import type { SessionTurnFold } from '../../sessions/domain/transcript/session-turn.policy';
import {
  WorkSessionEntity,
  type WorkSessionProps,
} from '../../sessions/domain/work-session.entity';
import {
  BotSubscriptionEntity,
  type BotSubscriptionProps,
} from '../modules/work/domain/subscriptions/bot-subscription.entity';

/**
 * The entities a bots-chat unit spec has its doubles answer: each is the real
 * one, whole, and a spec names only what its case turns on.
 */

export function botOf({
  id = testId('bot-1'),
  createdAt,
  ...props
}: Partial<BotProps> & { id?: BotId; createdAt?: Date } = {}): BotEntity {
  return BotEntity.create({
    id,
    createdAt,
    props: {
      organizationId: testId('org-1'),
      createdByUserId: testId('owner-1'),
      name: 'Ada',
      description: '',
      avatarColor: 'mint',
      groupId: null,
      position: 0,
      homeHostId: null,
      provider: 'glm',
      model: null,
      effort: null,
      permission: 'auto',
      learnAutomatically: true,
      urgentNoticesTo: null,
      ...props,
    },
  });
}

export function projectOf(
  id: ProjectId,
  name: string,
  props: Partial<ProjectProps> = {},
): ProjectEntity {
  return ProjectEntity.create({
    id,
    props: {
      organizationId: testId('org-1'),
      name,
      slug: name.toLowerCase().replace(/\s+/g, '-'),
      archivedAt: null,
      createdByUserId: testId('owner-1'),
      repositories: [],
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
      ...props,
    },
  });
}

/** The repositories a project holds, by full name; the first is its default. */
export function projectRepositoriesOf(...fullNames: string[]): ProjectRepositoryProps[] {
  return fullNames.map((repositoryFullName, index) => ({
    installationId: 'inst-1',
    githubRepoId: String(index + 1),
    repositoryFullName,
    baseBranch: 'main',
    isDefault: index === 0,
  }));
}

export function sessionOf({
  id = testId('session-1'),
  ...props
}: Partial<WorkSessionProps> & { id?: SessionId } = {}): WorkSessionEntity {
  const requested = WorkSessionEntity.request({
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    createdByUserId: testId('owner-1'),
    hostId: testId('host-1'),
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
  });
  return WorkSessionEntity.create({ id, props: { ...requested.getProps(), ...props } });
}

export function sessionTurnOf(seq: number, state: SessionTurnFold['state']): SessionTurnFold {
  return {
    seq,
    origin: 'person',
    drive: 'interactive',
    state,
    prompt: null,
    observedWorking: false,
    startedAt: null,
    endedAt: null,
    exitCode: null,
    agentSessionId: null,
    result: null,
    failureDetail: null,
    costUsd: null,
    permissionDenials: 0,
    outputRef: null,
    model: null,
    inputTokens: null,
    outputTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
  };
}

/** A bot's subscription to one task of a session. */
export function subscriptionOf(props: Partial<BotSubscriptionProps> = {}): BotSubscriptionEntity {
  return BotSubscriptionEntity.create({
    id: 'sub-1',
    createdAt: new Date('2026-10-22T10:00:00Z'),
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      resourceKind: 'session',
      resourceId: 'session-1',
      pullRequest: null,
      originTurnId: 'turn-1',
      purpose: 'research',
      until: 'task',
      watchedTurn: 1,
      credentialScopes: null,
      timeZone: 'UTC',
      lastTurn: null,
      lastState: null,
      wakes: 0,
      terminalWatch: null,
      matches: 0,
      taskEvents: null,
      version: 1,
      ...props,
    },
  });
}
