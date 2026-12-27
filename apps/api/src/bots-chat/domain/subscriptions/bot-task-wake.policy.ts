import {
  BOT_TASK_WAKE_EVENTS,
  type BotPlanWatchScope,
  type BotTaskEvent,
  type BotTaskWakeEvent,
  type PlanTaskEventKind,
  type TaskStatus,
} from '@oppenheimer/shared';
import { eventNote } from '../messages/bot-history.policy';
import { BotMessageEntity } from '../messages/bot-message.entity';
import { promptText } from '../tools/bot-prompt-text.policy';
import { fenceUntrusted } from '../tools/bot-tool-text.policy';
import { BotTurnEntity } from '../turns/bot-turn.entity';

/**
 * A bot following a project, or one milestone of it, as rules: which change to
 * a task there wakes it, what the wake is
 * keyed on, and what the bot reads. The wake is the change as Plan logged
 * it: the task's title, fenced, and the columns it moved between, never its
 * notes; `get_task` reads the rest. Pure.
 */

/** The longest title a wake quotes; the task's own limit is longer. */
const TITLE_QUOTE_MAX = 200;

/** The columns as the bot's plan tools name them. */
const COLUMNS: Readonly<Record<TaskStatus, string>> = {
  todo: 'Not started',
  doing: 'In progress',
  review: 'In review',
  done: 'Done',
};

/** The stored changes a subscription follows, keeping only those Plan still logs; null for none stored. */
export function knownTaskEvents(stored: readonly string[] | null): PlanTaskEventKind[] | null {
  return stored ? BOT_TASK_WAKE_EVENTS.filter((kind) => stored.includes(kind)) : null;
}

/** Who made a change, as the log names them. */
export type TaskActivityActor =
  | { type: 'user'; userId: string }
  | { type: 'agent'; userId: string; agentId: string };

/** A logged change to a task as a wake reads it (`TaskActivityLoggedDomainEvent`). */
export interface TaskActivityFields {
  /** The domain event's id: one turn per change, however often it is delivered. */
  eventId: string;
  taskId: string;
  kind: BotTaskWakeEvent;
  projectId: string;
  milestoneId: string | null;
  title: string;
  from: TaskStatus | null;
  to: TaskStatus | null;
  actor: TaskActivityActor;
}

export type TaskWakeDecision =
  /** Nothing to do: the bot follows other changes, or made this one itself. */
  { kind: 'skip'; reason: 'not_followed' | 'own_change' } | { kind: 'wake' };

/**
 * Whether a change wakes a bot that follows the task's project or milestone:
 * one of the changes it named, made by anyone but the bot itself, since it
 * already knows what it did, and a bot woken by its own moves would wake
 * itself for ever. A watch on a project lasts until the bot unwatches it or
 * loses the project, so it has no wake limit; what holds it in is that a
 * person or another agent has to change something.
 */
export function taskWakeFor(
  subscription: { botId: string; taskEvents: readonly PlanTaskEventKind[] },
  change: Pick<TaskActivityFields, 'kind' | 'actor'>,
): TaskWakeDecision {
  if (!subscription.taskEvents.includes(change.kind))
    return { kind: 'skip', reason: 'not_followed' };
  if (change.actor.type === 'agent' && change.actor.agentId === subscription.botId) {
    return { kind: 'skip', reason: 'own_change' };
  }
  return { kind: 'wake' };
}

/** What a task's wake tells the bot. */
export interface TaskWake extends TaskActivityFields {
  subscriptionId: string;
  scope: BotPlanWatchScope;
  /**
   * The project's or the milestone's id the subscription follows: the task's
   * old place, for a wake about a task that moved out of it.
   */
  followedId: string;
  /** The project's or the milestone's name as read at the wake; null when it could not be. */
  followedName: string | null;
  purpose: string | null;
  /** Whether the change was made by the bot's owner. */
  byOwner: boolean;
}

/** The key that makes one change one turn of the bot (`UQ_bot_turn_source`). */
export function taskWakeSourceKey(wake: Pick<TaskWake, 'subscriptionId' | 'eventId'>): string {
  return `subscription:${wake.subscriptionId}:task:${wake.eventId}`;
}

/** What happened, in a clause: "moved from Not started to In progress". */
export function taskChangePhrase(wake: Pick<TaskWake, 'kind' | 'from' | 'to'>): string {
  const column = (status: TaskStatus | null) =>
    status ? COLUMNS[status] : promptText('plan/wake-task.some-column');
  switch (wake.kind) {
    case 'created':
      return promptText('plan/wake-task.created', { column: column(wake.to) });
    case 'status_changed':
      return promptText('plan/wake-task.status-changed', {
        from: column(wake.from),
        to: column(wake.to),
      });
    case 'completed':
      return promptText('plan/wake-task.completed');
    case 'reopened':
      return promptText('plan/wake-task.reopened', { column: column(wake.to) });
    case 'blocked':
      return promptText('plan/wake-task.blocked');
    case 'unblocked':
      return promptText('plan/wake-task.unblocked');
    case 'deleted':
      return promptText('plan/wake-task.deleted');
    case 'rescheduled':
      return promptText('plan/wake-task.rescheduled');
    case 'reassigned':
      return promptText('plan/wake-task.reassigned');
    case 'session_linked':
      return promptText('plan/wake-task.session-linked');
  }
}

/**
 * The wake's words for the bot, as it reads them now and in its history.
 * The title is the task's words, written by anyone who can edit the plan,
 * so it is fenced; the purpose is the bot's own words from when it watched.
 */
export function taskWakeText(wake: TaskWake): string {
  const followed = wake.followedName
    ? promptText('plan/wake-task.followed-by-name', {
        scope: wake.scope,
        name: wake.followedName,
        id: wake.followedId,
      })
    : promptText('plan/wake-task.followed-by-id', { scope: wake.scope, id: wake.followedId });
  const who = promptText(
    wake.byOwner
      ? wake.actor.type === 'agent'
        ? 'plan/wake-task.by-an-agent-for-the-person'
        : 'plan/wake-task.by-the-person'
      : 'plan/wake-task.by-someone-else',
  );
  const lines = [
    promptText('plan/wake-task.headline', {
      followed,
      changed: taskChangePhrase(wake),
      who,
      taskId: wake.taskId,
    }),
    fenceUntrusted('task_title', wake.title.slice(0, TITLE_QUOTE_MAX)),
  ];
  if (wake.purpose) lines.push(promptText('plan/wake-task.followed-to', { purpose: wake.purpose }));
  lines.push(
    wake.kind === 'deleted'
      ? promptText('plan/wake-task.gone')
      : promptText('plan/wake-task.read-it', { taskId: wake.taskId }),
  );
  lines.push(promptText('plan/wake-task.still-subscribed', { scope: wake.scope }));
  return lines.join('\n');
}

/**
 * What a turn opened by a task's wake is asked: the wake as Oppenheimer's
 * note, then what to do about it.
 */
export function taskWakePrompt(_event: BotTaskEvent, content: string): string {
  return `${eventNote(content)}

${promptText('plan/wake-task.ask')}`;
}

/**
 * The turn a task's wake queues and the event line that opens it: in the
 * background lane, as the bot's owner, with the scopes and zone of the turn
 * that subscribed, keyed so a change delivered twice is one turn.
 */
export function taskWakeTurn(
  props: Omit<Parameters<typeof BotTurnEntity.queue>[0], 'origin' | 'sourceKey' | 'lane'>,
  wake: TaskWake,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const turn = BotTurnEntity.queue({
    ...props,
    origin: 'subscription',
    lane: 'background',
    sourceKey: taskWakeSourceKey(wake),
  });
  const opening = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    turnId: turn.id,
    role: 'event',
    content: taskWakeText(wake),
    event: {
      kind: 'task',
      subscriptionId: wake.subscriptionId,
      scope: wake.scope,
      projectId: wake.projectId,
      milestoneId: wake.milestoneId,
      taskId: wake.taskId,
      title: wake.title.slice(0, TITLE_QUOTE_MAX),
      event: wake.kind,
      from: wake.from,
      to: wake.to,
    },
    steps: [],
    position: 0,
  });
  return { turn, opening };
}
