import { z } from 'zod';
import { PAGINATION } from '../constants/index.js';
import { timeZoneSchema } from './automation.schema.js';
import { projectIdSchema, sessionIdSchema, taskIdSchema } from './ids.js';
import { SHORT_LIST_CURSOR_MAX } from './pagination.schema.js';
import { calendarDateSchema, uuidSchema } from './scalars.js';
import { createSessionSchema, startCloudSessionSchema } from './session.schema.js';

/**
 * Plan's board: a **task** is work a person asks for, filed under a project and
 * optionally under one of that project's **milestones**, in one of four
 * columns. A task starts sessions or links existing ones; the session is where
 * the work happens.
 *
 * Dates are wall-clock: a due date is a calendar day and a due time a time of
 * day, both read in the viewer's own timezone. Nothing fires on them, so no
 * timezone is stored. A focus date is the day the person means to work on it,
 * apart from when it is due: To do lists it that day and every later one until
 * it is done.
 */

/** The board's columns, in the order the board draws them. */
export const TASK_STATUSES = ['todo', 'doing', 'review', 'done'] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

/**
 * The statuses attaching a session moves to In progress: work not started yet.
 * In progress and Done stay as they are.
 */
export const TASK_STATUSES_BEFORE_WORK: readonly TaskStatus[] = ['todo'];

/**
 * How much a task matters, most first: the order a list sorted by priority
 * draws them in, and the order of the picker. A task with none (`null`, the
 * default) sorts after Low. Priority never moves a card on the board: its
 * place in a column is the person's own order.
 */
export const TASK_PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

/**
 * Who made a task: its person, or an agent working for them (a bot, or a call
 * on an API token or an OAuth grant). An agent's task waits in Plan's Inbox
 * until the person triages it.
 */
export const TASK_ORIGINS = ['person', 'agent'] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export const TASK_TITLE_MAX = 500;
export const TASK_NOTES_MAX = 10_000;
export const MILESTONE_NAME_MAX = 200;
/** Why a task is blocked, in a sentence. */
export const TASK_BLOCKED_REASON_MAX = 500;
/** A client's `Idempotency-Key` on a create, so a retried request makes one row. */
export const IDEMPOTENCY_KEY_MAX = 128;

/**
 * The version a writer read. With it a write is refused (`TASKS_008`) when
 * someone else wrote first; without it the write lands, and still bumps the
 * version, so a writer that did send one sees it changed.
 */
export const expectedVersionSchema = z.number().int().min(1);

export { calendarDateSchema };

/** A time of day, `HH:MM`, 24-hour. */
export const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const timeOfDaySchema = z.string().regex(TIME_OF_DAY_PATTERN);

const taskTitleSchema = z.string().trim().min(1).max(TASK_TITLE_MAX);
const taskNotesSchema = z.string().max(TASK_NOTES_MAX);
const milestoneNameSchema = z.string().trim().min(1).max(MILESTONE_NAME_MAX);
const blockedReasonSchema = z.string().trim().min(1).max(TASK_BLOCKED_REASON_MAX);

/** A due time needs a due date; the console picks today when a time comes first. */
function dueTimeHasDate(value: { dueDate?: string | null; dueTime?: string | null }): boolean {
  return !value.dueTime || Boolean(value.dueDate);
}

/**
 * `POST /tasks`. Without a project the task is filed under the workspace's
 * Unassigned project, as a session is. A milestone brings its own project, so a
 * `projectId` that disagrees with it is refused. New tasks go to the end of
 * their column.
 */
export const createTaskSchema = z
  .object({
    title: taskTitleSchema,
    notes: taskNotesSchema.optional(),
    status: taskStatusSchema.default('todo'),
    projectId: projectIdSchema.optional(),
    milestoneId: uuidSchema.nullable().optional(),
    dueDate: calendarDateSchema.nullable().optional(),
    dueTime: timeOfDaySchema.nullable().optional(),
    focusDate: calendarDateSchema.nullable().optional(),
    priority: taskPrioritySchema.nullable().optional(),
  })
  .refine(dueTimeHasDate, { path: ['dueTime'] });

export type CreateTaskDto = z.infer<typeof createTaskSchema>;

/**
 * `PATCH /tasks/{id}`. Every field optional; `null` clears. The status is not
 * here: a column change is a move, which also says where in the column.
 * Changing the project drops a milestone of another project; choosing a milestone moves
 * the task to the milestone's project. A due time sent alone is of the day the
 * task has, which the server checks; sent with that day, it would undo a move
 * made meanwhile.
 */
export const updateTaskSchema = z
  .object({
    title: taskTitleSchema.optional(),
    notes: taskNotesSchema.optional(),
    projectId: projectIdSchema.optional(),
    milestoneId: uuidSchema.nullable().optional(),
    dueDate: calendarDateSchema.nullable().optional(),
    dueTime: timeOfDaySchema.nullable().optional(),
    /** The day it is on To do from; `null` takes it off. */
    focusDate: calendarDateSchema.nullable().optional(),
    /**
     * `true` takes it off To do, its due date included, until it gets a TODO
     * day again or its due date changes, which put it back on their own.
     */
    offTodo: z.boolean().optional(),
    /** `null` takes the priority off. */
    priority: taskPrioritySchema.nullable().optional(),
    /** Marks the task blocked and says why; `null` unblocks it. Done unblocks it too. */
    blockedReason: blockedReasonSchema.nullable().optional(),
    expectedVersion: expectedVersionSchema.optional(),
  })
  .refine((value) => value.dueDate === undefined || dueTimeHasDate(value), { path: ['dueTime'] });

export type UpdateTaskDto = z.infer<typeof updateTaskSchema>;

/**
 * `POST /tasks/{id}/move`: into a column, directly after another task of that
 * column, first when `afterTaskId` is null, or last with `position: 'end'`
 * (and no `afterTaskId`). The board may be filtered and reads a column a page
 * at a time, so "after the card above where it was dropped" is the position a
 * drag names, and the end of the column is the one a client that has not read
 * the whole column can name (Move to); the server places it between that task
 * and whatever follows it, or after the column's last task.
 */
export const moveTaskSchema = z
  .object({
    status: taskStatusSchema,
    afterTaskId: taskIdSchema.nullable().optional(),
    position: z.literal('end').optional(),
    expectedVersion: expectedVersionSchema.optional(),
  })
  .refine((move) => (move.position === 'end') !== (move.afterTaskId !== undefined), {
    path: ['position'],
  });

export type MoveTaskDto = z.infer<typeof moveTaskSchema>;

/**
 * Attaching a session moves a task that has not started to In progress, but
 * only if it is still where the person saw it when they clicked: a drag made
 * after the click wins.
 */
const seenStatusSchema = taskStatusSchema;

/**
 * `POST /tasks/{id}/sessions`: start a session for the task. The session is
 * New session's body (a worktree, a folder, or Claude Code's cloud with
 * `cloud: true`), filed under the task's project whatever `projectId` says.
 */
export const startTaskSessionSchema = z.object({
  session: createSessionSchema,
  seenStatus: seenStatusSchema,
});

export type StartTaskSessionDto = z.infer<typeof startTaskSessionSchema>;

/**
 * `POST /tasks/{id}/sessions/cloud`: start a session for the task in a
 * vendor's cloud (Cursor's), with no host: `POST /sessions/cloud`'s body,
 * filed under the task's project.
 */
export const startTaskCloudSessionSchema = z.object({
  cloud: startCloudSessionSchema.omit({ projectId: true }),
  seenStatus: seenStatusSchema,
});

export type StartTaskCloudSessionDto = z.infer<typeof startTaskCloudSessionSchema>;

/** `PUT /tasks/{id}/sessions/{sessionId}`: link a session that already exists. */
export const linkTaskSessionSchema = z.object({
  seenStatus: seenStatusSchema,
});

export type LinkTaskSessionDto = z.infer<typeof linkTaskSessionSchema>;

/** The most tasks one page of `GET /tasks` holds, and how many a page holds unless asked. */
export const TASK_LIST_PAGE_MAX = 200;
export const TASK_LIST_PAGE_DEFAULT = 50;
/**
 * How many pages of `TASK_LIST_PAGE_MAX` a client walks at most: two
 * thousand tasks, far past what one screen of them draws. Past them the
 * console and `opp tasks list` say they stopped.
 */
export const TASK_WALK_PAGES_MAX = 10;

/** `'true'` or `'false'` read as themselves: `z.coerce.boolean()` would take `'false'` for true. */
const queryFlag = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

/**
 * A zone Postgres reads as JavaScript does: an IANA name (`Europe/Madrid`,
 * `UTC`, `Etc/GMT+5`). An offset (`+05:30`, `-0300`) passes `Intl`, but
 * `AT TIME ZONE` reads it as POSIX, its sign flipped, so it is refused.
 */
const ianaTimeZoneSchema = timeZoneSchema.refine(
  (zone) => /^[A-Za-z]/.test(zone) && !/^(UTC|GMT)[+-]/i.test(zone),
  { message: 'an IANA time zone name, not an offset' },
);

/**
 * `GET /tasks`: one page of tasks in board order (status, then rank). Every
 * filter narrows: a project, a milestone, the tasks a session is on, a range
 * of due dates (the calendar's window), some statuses (comma-separated),
 * blocked or not, blocked or in progress or neither (a project's page), the
 * agent's tasks that wait for their person (the Inbox's),
 * and the tasks To do lists on a day. That last one takes `todoDay`, `today`
 * (the reader's day) and `timeZone` (the reader's zone, what "ticked done
 * that day" is read in) together. `cursor` is the previous page's
 * `meta.nextCursor`.
 */
export const listTasksQuerySchema = z
  .object({
    projectId: projectIdSchema.optional(),
    milestoneId: uuidSchema.optional(),
    sessionId: sessionIdSchema.optional(),
    dueFrom: calendarDateSchema.optional(),
    dueTo: calendarDateSchema.optional(),
    status: z
      .preprocess(
        (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
        z.array(taskStatusSchema).min(1).max(TASK_STATUSES.length),
      )
      .optional(),
    blocked: queryFlag,
    blockedOrDoing: queryFlag,
    awaitingTriage: queryFlag,
    todoDay: calendarDateSchema.optional(),
    today: calendarDateSchema.optional(),
    timeZone: ianaTimeZoneSchema.optional(),
    limit: z.coerce
      .number<number>()
      .int()
      .min(1)
      .max(TASK_LIST_PAGE_MAX)
      .default(TASK_LIST_PAGE_DEFAULT),
    cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
  })
  .refine((query) => !query.dueFrom || !query.dueTo || query.dueFrom <= query.dueTo, {
    path: ['dueTo'],
  })
  .refine(
    (query) =>
      (query.todoDay === undefined) === (query.today === undefined) &&
      (query.todoDay === undefined) === (query.timeZone === undefined),
    { path: ['todoDay'], message: '`todoDay`, `today` and `timeZone` go together' },
  );

export type ListTasksQueryDto = z.infer<typeof listTasksQuerySchema>;
export type ListTasksQueryInput = z.input<typeof listTasksQuerySchema>;

/** The most cards one page of a board column holds, and how many a page holds unless asked. */
export const TASK_COLUMN_PAGE_MAX = 100;
export const TASK_COLUMN_PAGE_DEFAULT = 50;
/** The most projects one column read narrows to: the board's Project facet, picked one by one. */
export const TASK_COLUMN_PROJECTS_MAX = 50;

/**
 * `GET /plan/columns/{status}`: one page of a board column, narrowed as the
 * board is. `projectIds` is a comma-separated list (absent is every project);
 * `cursor` is the previous page's `meta.nextCursor`.
 */
export const findTaskColumnQuerySchema = z.object({
  projectIds: z
    .preprocess(
      (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
      z.array(projectIdSchema).min(1).max(TASK_COLUMN_PROJECTS_MAX),
    )
    .optional(),
  milestoneId: uuidSchema.optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(TASK_COLUMN_PAGE_MAX)
    .default(TASK_COLUMN_PAGE_DEFAULT),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});

export type FindTaskColumnQueryDto = z.infer<typeof findTaskColumnQuerySchema>;

/**
 * `GET /plan/counts`: the board's header counts under the board's filter.
 * `today` is the reader's day (`YYYY-MM-DD`): a task is overdue when it is
 * open and due before it, the rule `TaskEntity.isOverdue` applies in the
 * console, so the server never guesses the reader's time zone.
 */
export const findTaskCountsQuerySchema = findTaskColumnQuerySchema
  .pick({ projectIds: true, milestoneId: true })
  .extend({ today: calendarDateSchema });

export type FindTaskCountsQueryDto = z.infer<typeof findTaskCountsQuerySchema>;

/**
 * A milestone runs from `startDate` to `targetDate`, its end. Either may be
 * empty; when both are set the start is on or before the end.
 */
function milestoneDatesInOrder(value: { startDate?: string | null; targetDate?: string | null }) {
  return !value.startDate || !value.targetDate || value.startDate <= value.targetDate;
}

/** `POST /milestones`. A milestone always has a project: it is what the project is aiming for. */
export const createMilestoneSchema = z
  .object({
    name: milestoneNameSchema,
    projectId: projectIdSchema,
    startDate: calendarDateSchema.nullable().optional(),
    targetDate: calendarDateSchema.nullable().optional(),
  })
  .refine(milestoneDatesInOrder, {
    path: ['targetDate'],
    params: { i18nKey: 'validation.endBeforeStart' },
  });

export type CreateMilestoneDto = z.infer<typeof createMilestoneSchema>;

/** `PATCH /milestones/{id}`. Moving a milestone to another project moves its tasks with it. */
export const updateMilestoneSchema = z
  .object({
    name: milestoneNameSchema.optional(),
    projectId: projectIdSchema.optional(),
    startDate: calendarDateSchema.nullable().optional(),
    targetDate: calendarDateSchema.nullable().optional(),
    expectedVersion: expectedVersionSchema.optional(),
  })
  .refine(milestoneDatesInOrder, {
    path: ['targetDate'],
    params: { i18nKey: 'validation.endBeforeStart' },
  });

export type UpdateMilestoneDto = z.infer<typeof updateMilestoneSchema>;

/** The page `GET /milestones` answers when asked for no size. */
export const MILESTONES_PAGE_SIZE = 50;
/** The longest `q` `GET /milestones` takes: a name is at most this long. */
export const MILESTONES_QUERY_MAX = 200;

/**
 * `GET /milestones`: one page of the workspace's milestones, or one project's,
 * oldest first, by cursor. `projectIds` narrows to several projects, as the
 * board's Project facet does. `q` keeps those whose name holds the term,
 * case-insensitive and literally (`%` and `_` are letters, not wildcards).
 */
export const listMilestonesQuerySchema = z.object({
  projectId: projectIdSchema.optional(),
  // The board's Project facet, picked one by one: a comma-separated list.
  projectIds: z
    .preprocess(
      (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
      z.array(projectIdSchema).min(1).max(TASK_COLUMN_PROJECTS_MAX),
    )
    .optional(),
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(MILESTONES_QUERY_MAX))
    .optional(),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(MILESTONES_PAGE_SIZE),
});

export type ListMilestonesQueryDto = z.infer<typeof listMilestonesQuerySchema>;

/** The task events that change the task itself: all of them but `focused`, a move of its TODO day. */
export const PLAN_TASK_CHANGE_KINDS = [
  'created',
  'deleted',
  'completed',
  'reopened',
  'status_changed',
  'rescheduled',
  'reassigned',
  'blocked',
  'unblocked',
  'session_linked',
] as const;
/**
 * What Plan's event log records, and nothing else. A reorder
 * within a column and edits to a title, notes or a milestone's description
 * write nothing; a new kind needs a reader first.
 */
export const PLAN_TASK_EVENT_KINDS = [...PLAN_TASK_CHANGE_KINDS, 'focused'] as const;
export const PLAN_MILESTONE_EVENT_KINDS = [
  'milestone_created',
  'milestone_deleted',
  'milestone_renamed',
  'milestone_retargeted',
  'milestone_moved',
] as const;
export type PlanTaskEventKind = (typeof PLAN_TASK_EVENT_KINDS)[number];
export type PlanMilestoneEventKind = (typeof PLAN_MILESTONE_EVENT_KINDS)[number];
export type PlanEventKind = PlanTaskEventKind | PlanMilestoneEventKind;

/**
 * A `focused` change: the task's TODO day and whether it is off To do, before
 * and after. Written whenever either moves, so the To do list of a past day can
 * be rebuilt.
 */
export interface PlanFocusedPayload {
  from: string | null;
  to: string | null;
  wasOffTodo: boolean;
  offTodo: boolean;
}
