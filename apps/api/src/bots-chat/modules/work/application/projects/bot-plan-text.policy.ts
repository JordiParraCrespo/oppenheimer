import {
  type BotPlanWatchScope,
  type PlanTaskEventKind,
  TASK_NOTES_MAX,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TITLE_MAX,
  type TaskStatus,
} from '@oppenheimer/shared';
import type { ProjectPlanSummary } from '@oppenheimer/shared/plan';
import { z } from 'zod';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import type { PlanActor } from '../../../../../tasks/domain/plan-change.types';
import type { TaskEntity } from '../../../../../tasks/domain/task.entity';
import type { BotToolCallContext } from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { cut, formatToolTime } from '../../../../domain/tools/bot-tool-text.policy';
import type { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTION_PURPOSE_MAX } from '../../domain/subscriptions/bot-subscription.policy';
import type { TaskActivityFields, TaskWake } from '../../domain/subscriptions/bot-task-wake.policy';

/**
 * How the plan tools write what they read: tasks,
 * projects and summaries as labelled lines, the day in the sender's zone, and
 * the actor the bot writes as. Pure.
 */

/** The board's columns as a person reads them. */
export const COLUMN_NAMES: Record<TaskStatus, string> = {
  todo: 'Not started',
  doing: 'In progress',
  review: 'In review',
  done: 'Done',
};

/** The most tasks one `list_tasks` call returns. */
export const TASKS_LIMIT_MAX = 50;

/** A calendar day, `YYYY-MM-DD`, that exists. */
export const calendarDate = z.iso.date();
/** A time of day, `HH:MM`, 24-hour. */
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM, 24-hour');

/** How many tasks a `list_tasks` call returns when it names no limit. */
export const TASKS_LIMIT_DEFAULT = 25;

/** The column a new task goes to when the call names none. */
export const DEFAULT_COLUMN: TaskStatus = 'todo';

/** The board's columns as the model reads them: each status with the name the console shows. */
export function columnLegend(): string {
  const pairs = TASK_STATUSES.map((status) => `${status} (${COLUMN_NAMES[status]})`);
  return `${pairs.slice(0, -1).join(', ')} or ${pairs[pairs.length - 1]}`;
}

export const statusInput = z
  .enum(TASK_STATUSES)
  .describe(promptText('plan/tools.status', { columns: columnLegend() }));

/** A task's title, trimmed and bounded; each call site adds `.optional()` and its own description. */
export const titleInput = z.string().trim().min(1).max(TASK_TITLE_MAX);

/** A task's notes, bounded; each call site adds `.optional()` and its own description. */
export const notesInput = z.string().max(TASK_NOTES_MAX);
export const priorityInput = z.enum(TASK_PRIORITIES).describe(promptText('plan/tools.priority'));
export const expectedVersionInput = z
  .number()
  .int()
  .min(1)
  .describe(promptText('plan/tools.expected-version'));

/** A due time needs its day, as the shared task schemas say. */
export const dueTimeHasDate = (value: { due_date?: string | null; due_time?: string | null }) =>
  !value.due_time || Boolean(value.due_date);

/** The bot, acting for its owner: Plan's log names both. */
export function botActor(context: BotToolCallContext): PlanActor {
  return { type: 'agent', userId: context.owner.userId, agentId: context.botId };
}

/** The sender's calendar day, `YYYY-MM-DD`: what is overdue depends on where they are. */
export function todayIn(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function describeProject(project: ProjectEntity, context: BotToolCallContext): string {
  const parts = [
    `${project.repositories.length} repositories`,
    `default host ${project.defaultHostId ?? 'none'}`,
    `default agent ${project.defaultAgent ?? 'none'}`,
  ];
  if (project.isUnassigned) parts.push(promptText('plan/tools.describe-project'));
  if (project.archivedAt)
    parts.push(`archived ${formatToolTime(project.archivedAt, context.timeZone)}`);
  return `${project.id} "${project.name}" [${parts.join('; ')}]`;
}

/**
 * One project in full, as `get_project` and the project writes answer: each
 * repository with the installation and repository ids `update_project` takes
 * back, so a bot can keep the ones it does not mean to change.
 */
export function describeProjectInFull(project: ProjectEntity, context: BotToolCallContext): string {
  const repositories = project.repositories.map(
    (repository) =>
      `  - ${repository.repositoryFullName} (base ${repository.baseBranch})${repository.isDefault ? ' default' : ''} [installation_id ${repository.installationId}; github_repo_id ${repository.githubRepoId}]`,
  );
  return [
    `Project ${project.id} "${project.name}"${project.isUnassigned ? ` ${promptText('plan/tools.describe-project-in-full')}` : ''}`,
    `- slug: ${project.slug}`,
    `- archived: ${project.archivedAt ? formatToolTime(project.archivedAt, context.timeZone) : 'no'}`,
    `- default host: ${project.defaultHostId ?? 'none'}`,
    `- default agent: ${project.defaultAgent ?? 'none'}`,
    repositories.length
      ? `- repositories (${repositories.length}):\n${repositories.join('\n')}`
      : '- repositories: none',
    `- created: ${formatToolTime(project.createdAt, context.timeZone)}`,
  ].join('\n');
}

export function describeDue(task: TaskEntity): string {
  if (!task.dueDate) return 'no due date';
  return `due ${task.dueDate}${task.dueTime ? ` ${task.dueTime}` : ''}`;
}

export function describeTask(task: TaskEntity): string {
  const parts = [
    COLUMN_NAMES[task.status],
    `v${task.version}`,
    `project ${task.projectId}`,
    `milestone ${task.milestoneId ?? 'none'}`,
    describeDue(task),
    `priority ${task.priority ?? 'none'}`,
  ];
  if (task.blockedReason) parts.push(`blocked: ${task.blockedReason}`);
  return `${task.id} "${task.title}" [${parts.join('; ')}]`;
}

export function describeTaskInFull(task: TaskEntity, context: BotToolCallContext): string {
  const sessions = task.sessions.map(
    (link) =>
      `  - session ${link.sessionId} (${link.origin}, ${formatToolTime(link.linkedAt, context.timeZone)})`,
  );
  return [
    `Task ${task.id} "${task.title}"`,
    `- column: ${COLUMN_NAMES[task.status]} (${task.status})`,
    `- version: v${task.version}`,
    `- project: ${task.projectId}`,
    `- milestone: ${task.milestoneId ?? 'none'}`,
    `- due: ${describeDue(task)}`,
    `- priority: ${task.priority ?? 'none'}`,
    `- blocked: ${task.blockedReason ?? 'no'}`,
    `- completed: ${task.completedAt ? formatToolTime(task.completedAt, context.timeZone) : 'no'}`,
    `- updated: ${formatToolTime(task.updatedAt, context.timeZone)}`,
    sessions.length
      ? `- sessions (${sessions.length}):\n${sessions.join('\n')}`
      : '- sessions: none',
    task.notes ? `- notes:\n${cut(task.notes, 2_000)}` : '- notes: none',
  ].join('\n');
}

export function describeSummary(summary: ProjectPlanSummary, name: string | undefined): string {
  const lines = [
    promptText('plan/tools.describe-summary-project-tasks-done', {
      projectId: summary.projectId,
      name: name ? ` "${name}"` : '',
      replace: summary.status.replace('_', ' '),
      done: String(summary.done),
      total: String(summary.total),
    }),
  ];
  lines.push(
    summary.doing.length
      ? `- in progress: ${summary.doing.map((ref) => `${ref.taskId} "${ref.title}"`).join(', ')}`
      : '- in progress: nothing',
  );
  lines.push(
    summary.needsInput.length
      ? `- needs the person:\n${summary.needsInput
          .map(
            (item) =>
              `  - ${item.taskId} "${item.title}" ${item.reason === 'blocked' ? `blocked: ${item.detail}` : `overdue since ${item.detail}`}`,
          )
          .join('\n')}`
      : '- needs the person: nothing',
  );
  lines.push(
    summary.nextDue
      ? `- next due: ${summary.nextDue.taskId} "${summary.nextDue.title}" on ${summary.nextDue.dueDate}`
      : promptText('plan/tools.describe-summary-next-due-open'),
  );
  lines.push(
    summary.milestones.length
      ? `- milestones:\n${summary.milestones
          .map(
            (milestone) =>
              `  - ${milestone.milestoneId} "${milestone.name}" ${milestone.done} of ${milestone.total} done; ${milestone.targetDate ? `target ${milestone.targetDate}` : 'no target date'}${milestone.completed ? '; complete' : ''}`,
          )
          .join('\n')}`
      : '- milestones: none',
  );
  return lines.join('\n');
}

/** A project or a milestone a bot follows, as its subscription names it. */
export interface PlanWatch {
  scope: BotPlanWatchScope;
  id: string;
  taskEvents: readonly PlanTaskEventKind[];
}

/** A new project or milestone subscription from the turn that asked for it. */
export function toPlanWatchProps(
  asker: Pick<
    BotToolCallContext,
    'organizationId' | 'botId' | 'turnId' | 'credentialScopes' | 'timeZone'
  >,
  watch: PlanWatch,
  purpose: string | null,
): Parameters<typeof BotSubscriptionEntity.subscribeToPlan>[0] {
  return {
    organizationId: asker.organizationId,
    botId: asker.botId,
    scope: watch.scope,
    resourceId: watch.id,
    taskEvents: watch.taskEvents,
    originTurnId: asker.turnId,
    purpose: purpose?.slice(0, BOT_SUBSCRIPTION_PURPOSE_MAX) ?? null,
    credentialScopes: asker.credentialScopes,
    timeZone: asker.timeZone,
  };
}

/** One line of `list_watches` for a project or a milestone. */
export function describePlanWatch(
  subscription: BotSubscriptionEntity,
  watch: PlanWatch,
  timeZone: string,
): string {
  const purpose = subscription.purpose ? ` — ${subscription.purpose}` : '';
  const parts = [
    `on ${watch.taskEvents.join(', ')}`,
    `woke you ${subscription.wakes} time${subscription.wakes === 1 ? '' : 's'}`,
    `since ${formatToolTime(subscription.createdAt, timeZone)}`,
  ];
  return `${watch.scope} ${watch.id} [${parts.join('; ')}]${purpose}`;
}

/** What a change wakes the bot with: the subscription, the change, and the name read now. */
export function toTaskWake(
  subscription: BotSubscriptionEntity,
  watch: PlanWatch,
  change: TaskActivityFields,
  read: { followedName: string | null; ownerUserId: string },
): TaskWake {
  return {
    ...change,
    subscriptionId: subscription.id,
    scope: watch.scope,
    followedId: watch.id,
    followedName: read.followedName,
    purpose: subscription.purpose,
    byOwner: change.actor.userId === read.ownerUserId,
  };
}

/** A logged change as the tasks module's event carries it, delivered as a plain object. */
export interface TaskActivityPayload extends Omit<TaskActivityFields, 'eventId' | 'taskId'> {
  /** The event's own id. */
  id: string;
  /** The task's id. */
  aggregateId: string;
}

/** The change a wake reads, from the event that logged it. */
export function toTaskActivityFields(event: TaskActivityPayload): TaskActivityFields {
  return {
    eventId: event.id,
    taskId: event.aggregateId,
    kind: event.kind,
    projectId: event.projectId,
    milestoneId: event.milestoneId,
    title: event.title,
    from: event.from,
    to: event.to,
    actor: event.actor,
  };
}
