import type { AccessScope } from '@oppenheimer/backend-authz';
import type { ProjectId, SessionId, TaskId, TaskStatus } from '@oppenheimer/shared';
import type { PlanSummaryTask } from '@oppenheimer/shared/plan';
import type { Option } from 'oxide.ts';
import type { TaskEntity, TaskSessionLink } from '../domain/task.entity';

/**
 * Where a task goes in a column: first, last, or directly after another task of
 * that column. The board may be filtered, so "after the card above where it was
 * dropped" is the one position a client can name.
 */
export interface TaskPlacement {
  status: TaskStatus;
  after: { kind: 'first' } | { kind: 'last' } | { kind: 'task'; taskId: TaskId };
}

export interface TaskListFilter {
  projectId?: ProjectId;
  milestoneId?: string;
  /** The tasks a session is on. */
  sessionId?: SessionId;
  dueFrom?: string;
  dueTo?: string;
  /** Only these columns. */
  statuses?: readonly TaskStatus[];
  /** Waiting on a person (`blockedReason` set), or not. */
  blocked?: boolean;
  /** Waiting on a person or in progress (a project's page), or neither. */
  blockedOrDoing?: boolean;
  /** An agent's tasks their person has not taken up, not done: the Inbox's. */
  awaitingTriage?: boolean;
  /** The tasks To do may list on a day; see `TodoDayFilter`. */
  todo?: TodoDayFilter;
}

/**
 * The tasks on To do's `day`: those `todoReasonsOf` in `@oppenheimer/shared/plan`
 * gives a reason, which is the one rule; the repository reads it in SQL and
 * `tasks.integration.spec.ts` holds the two to the same answer case by case.
 * `today` is the reader's day and `timeZone` their zone.
 */
export interface TodoDayFilter {
  day: string;
  today: string;
  timeZone: string;
}

/** Where a walk of `findPage` stands: the last task's column and rank, board order's whole key. */
export interface TaskListKey {
  status: TaskStatus;
  rank: string;
}

/** One page of tasks in board order, how many match in all, and the key to read after (null on the last). */
export interface TaskListPage {
  items: TaskEntity[];
  total: number;
  next: TaskListKey | null;
}

/** How many tasks each project and milestone holds, and how many of them are done. */
export interface TaskTally {
  total: number;
  done: number;
}

/** The workspace's tasks counted by project and by milestone; see `findBreakdown`. */
export interface TaskBreakdown {
  total: number;
  projects: (TaskTally & { projectId: ProjectId })[];
  milestones: (TaskTally & { milestoneId: string })[];
}

/** What a board column is narrowed to, as the board narrows it: every filter narrows. */
export interface TaskColumnFilter {
  /** Absent is every project. */
  projectIds?: readonly ProjectId[];
  milestoneId?: string;
}

/**
 * One page of a board column, in board order, and how many cards the whole
 * column holds under the same filter. `nextRank` is the rank to read after for
 * the next page; null on the last.
 */
export interface TaskColumnPage {
  items: TaskEntity[];
  total: number;
  nextRank: string | null;
}

/** The board header's counts under a filter; see `findCounts`. */
export interface TaskCounts {
  open: number;
  doing: number;
  done: number;
  overdue: number;
}

/** `stale-position` when the task to land after is not in that column any more. */
export type TaskPlaceOutcome = 'placed' | 'stale-position';

/**
 * A create that answers the task an earlier request with the same idempotency
 * key made, instead of making a second one. `milestone-changed` when the
 * milestone it is filed in left that project or was deleted meanwhile; nothing
 * was made.
 */
export type TaskInsertOutcome = TaskPlaceOutcome | 'milestone-changed' | { existingId: TaskId };

/** `version-conflict` when the row no longer holds the version the write needs; nothing changed. */
export type TaskWriteOutcome = 'saved' | 'version-conflict';
/** `milestone-changed` as on an insert: file the task again (`followMilestone`). */
export type TaskSaveOutcome = TaskWriteOutcome | 'milestone-changed';
export type TaskMoveOutcome = TaskPlaceOutcome | 'version-conflict';

/** `session-not-found` when the session is missing or in another workspace. */
export type TaskAttachOutcome = 'attached' | 'session-not-found';

/**
 * Reads take an {@link AccessScope}; writes take a task the caller already read
 * through one. A task's place in its column is the repository's to choose, in the
 * same transaction as the write, because it depends on its neighbours. Every write bumps the
 * task's version, logs the changes the task recorded to `plan_event` and stages
 * its events, in one transaction.
 */
export interface TaskRepositoryPort {
  /**
   * What `summarizePlan` reads of every task matching the filter, in board
   * order: for the plan summary, which the API computes over a project's
   * whole board. One statement of those columns alone, so a board's links and
   * notes are never read for it. No HTTP list reads it; those read `findPage`.
   */
  findSummaryTasks(scope: AccessScope, filter: TaskListFilter): Promise<PlanSummaryTask[]>;
  /**
   * One page of the tasks matching the filter, in board order (status, then
   * rank), after `after` (from the start when absent), at most `limit`, with
   * how many match in all and the tasks' links.
   */
  findPage(
    scope: AccessScope,
    filter: TaskListFilter,
    limit: number,
    after?: TaskListKey,
  ): Promise<TaskListPage>;
  /**
   * The caller's tasks counted in one statement: in all, and per project and
   * per milestone with how many are done. One row per project or milestone
   * that holds a task, so the answer is as long as those lists, never the
   * tasks'.
   */
  findBreakdown(scope: AccessScope): Promise<TaskBreakdown>;
  /**
   * One page of a column: the tasks in `status` matching the filter whose rank
   * sorts after `afterRank` (from the top when absent), at most `limit`, with
   * the column's total and links.
   */
  findColumnPage(
    scope: AccessScope,
    status: TaskStatus,
    filter: TaskColumnFilter,
    limit: number,
    afterRank?: string,
  ): Promise<TaskColumnPage>;
  /**
   * The board's counts under the filter, in one statement: open (not done), in
   * progress, done, and overdue (open and due before `today`, the reader's day,
   * as `TaskEntity.isOverdue` says in the console).
   */
  findCounts(scope: AccessScope, filter: TaskColumnFilter, today: string): Promise<TaskCounts>;
  /** `None` for a missing task and one outside the caller's scope alike. */
  findOneById(scope: AccessScope, id: string): Promise<Option<TaskEntity>>;
  /** Insert a new task at `placement`, setting its rank. */
  insert(task: TaskEntity, placement: TaskPlacement): Promise<TaskInsertOutcome>;
  /**
   * Write the fields a person edits: title, notes, due date and time, project,
   * milestone, blocked. Always only over the version and the filing `task` was
   * read at, named or not, so an edit made since is never undone: on `version-conflict`, read
   * the task again and edit that (`editOverRivals`).
   */
  saveFields(task: TaskEntity): Promise<TaskSaveOutcome>;
  /** Write that its person took it up (`triagedAt`), and nothing else. */
  saveTriage(task: TaskEntity): Promise<void>;
  /** Move the task to `placement`, setting its status and rank. */
  move(task: TaskEntity, placement: TaskPlacement): Promise<TaskMoveOutcome>;
  delete(task: TaskEntity): Promise<TaskWriteOutcome>;
  /**
   * Record a session on the task and apply the attach rule, in one transaction
   * under a lock on the task's row: the status is read there, so a drag that
   * committed after the click is what `seenStatus` is compared with.
   */
  attach(
    task: TaskEntity,
    link: TaskSessionLink,
    seenStatus: TaskStatus,
  ): Promise<TaskAttachOutcome>;
  /** Remove a session from the task. Removing one that is not there does nothing. */
  detach(task: TaskEntity, sessionId: SessionId): Promise<void>;
}
