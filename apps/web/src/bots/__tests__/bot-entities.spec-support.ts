import {
  BotConversationEntity,
  BotEntity,
  BotMessageEntity,
  type BotToolStep,
  BotTurnEntity,
} from '@oppenheimer/frontend-consumer';
import { botEntity as baseBotEntity } from '@oppenheimer/frontend-consumer/testing';
import type {
  BotCheckBackEvent,
  BotDreamEvent,
  BotGoalEvent,
  BotLoopEvent,
  BotPullRequestEvent,
  BotRoutineEvent,
  BotSessionEvent,
  BotTaskEvent,
} from '@oppenheimer/shared/schemas/bot';

/**
 * Real entities and whole events for the bots' specs: every field holds an
 * ordinary value, and a spec names only the ones it is about.
 */

const AT = new Date('2026-10-15T09:00:00Z');

export function botEntity(
  fields: Partial<
    Pick<
      BotEntity,
      'id' | 'name' | 'groupId' | 'position' | 'updatedAt' | 'lastActivityAt' | 'avatarColor'
    >
  > = {},
): BotEntity {
  const id = fields.id ?? 'bot-1';
  return baseBotEntity({
    id,
    name: fields.name ?? id,
    avatarColor: fields.avatarColor ?? 'mint',
    groupId: fields.groupId ?? null,
    position: fields.position ?? 0,
    permission: 'ask',
    createdAt: AT,
    updatedAt: fields.updatedAt ?? AT,
    lastActivityAt: fields.lastActivityAt ?? AT,
  });
}

export function botStep(fields: Partial<BotToolStep> = {}): BotToolStep {
  return {
    callId: 'c1',
    name: 'web_search',
    input: {},
    output: null,
    isError: false,
    sessionId: null,
    subagents: null,
    allowedBy: null,
    mailDraft: null,
    visual: null,
    rateLimit: null,
    ...fields,
  };
}

export function botMessage(
  fields: Partial<
    Pick<
      BotMessageEntity,
      'id' | 'turnId' | 'role' | 'content' | 'steps' | 'createdAt' | 'event' | 'attachments'
    >
  > = {},
): BotMessageEntity {
  return new BotMessageEntity(
    fields.id ?? 'm1',
    fields.turnId ?? null,
    fields.role ?? 'assistant',
    fields.content ?? '',
    fields.steps ?? [],
    fields.createdAt ?? AT,
    fields.event ?? null,
    fields.attachments ?? [],
  );
}

/** A turn that completed, unless its status says otherwise. */
export function botTurn(
  fields: Partial<
    Pick<
      BotTurnEntity,
      'id' | 'status' | 'provider' | 'model' | 'createdAt' | 'startedAt' | 'endedAt'
    >
  > = {},
): BotTurnEntity {
  return new BotTurnEntity(
    fields.id ?? 't1',
    fields.status ?? 'completed',
    fields.provider ?? 'anthropic',
    fields.model ?? 'claude-opus-5-5',
    null,
    0,
    0,
    false,
    fields.createdAt ?? AT,
    fields.startedAt === undefined ? AT : fields.startedAt,
    fields.endedAt === undefined ? AT : fields.endedAt,
  );
}

export function botConversation(
  messages: BotMessageEntity[],
  turns: BotTurnEntity[],
): BotConversationEntity {
  return new BotConversationEntity(messages, turns, messages.length);
}

export function routineEvent(fields: Partial<BotRoutineEvent> = {}): BotRoutineEvent {
  return {
    kind: 'routine',
    activity: 'ran',
    automationId: 'a-1',
    runId: null,
    name: 'PRs',
    reason: null,
    ...fields,
  };
}

export function sessionEvent(fields: Partial<BotSessionEvent> = {}): BotSessionEvent {
  return {
    kind: 'session',
    subscriptionId: 'sub-1',
    sessionId: 's-1',
    sessionName: 'Research',
    turn: 1,
    state: 'completed',
    ...fields,
  };
}

export function pullRequestEvent(fields: Partial<BotPullRequestEvent> = {}): BotPullRequestEvent {
  return {
    kind: 'pull_request',
    subscriptionId: 'sub-1',
    githubRepoId: '101',
    repository: 'acme/app',
    number: 412,
    event: 'pr_merged',
    ...fields,
  };
}

export function taskEvent(fields: Partial<BotTaskEvent> = {}): BotTaskEvent {
  return {
    kind: 'task',
    subscriptionId: 'sub-1',
    scope: 'project',
    projectId: 'project-1',
    milestoneId: null,
    taskId: 'task-1',
    title: 'Ship it',
    event: 'status_changed',
    from: 'todo',
    to: 'doing',
    ...fields,
  };
}

export function goalEvent(fields: Partial<BotGoalEvent> = {}): BotGoalEvent {
  return {
    kind: 'goal',
    activity: 'continued',
    goalId: 'goal-1',
    objective: 'Ship it',
    step: 2,
    limit: 5,
    reason: null,
    ...fields,
  };
}

export function loopEvent(fields: Partial<BotLoopEvent> = {}): BotLoopEvent {
  return {
    kind: 'loop',
    activity: 'stopped',
    loopId: 'loop-1',
    prompt: 'Check the deploy',
    intervalMinutes: 30,
    run: 1,
    reason: null,
    ...fields,
  };
}

export function checkBackEvent(fields: Partial<BotCheckBackEvent> = {}): BotCheckBackEvent {
  return {
    kind: 'check_back',
    chainId: 'chain-1',
    step: 1,
    chainStartedAt: AT.toISOString(),
    about: 'the deploy',
    ...fields,
  };
}

export function dreamEvent(fields: Partial<BotDreamEvent> = {}): BotDreamEvent {
  return {
    kind: 'dream',
    activity: 'dreamed',
    dreamId: 'dream-1',
    factsBefore: 12,
    factsAfter: 9,
    ...fields,
  };
}
