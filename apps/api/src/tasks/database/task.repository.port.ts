import type { AccessScope } from '@oppenheimer/backend-authz';
import type { TaskStatus } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { TaskEntity, TaskSessionLink } from '../domain/task.entity';

/**
 * Where a task goes in a column: first, last, or directly after another task of
 * that column. The board may be filtered, so "after the card above where it was
 * dropped" is the one position a client can name.
 */
export interface TaskPlacement {
  status: TaskStatus;
  after: { kind: 'first' } | { kind: 'last' } | { kind: 'task'; taskId: string };
}

export interface TaskListFilter {
  projectId?: string;
  milestoneId?: string;
  /** The tasks a session is on. */
  sessionId?: string;
  dueFrom?: string;
  dueTo?: string;
}

/** What a board column is narrowed to, as the board narrows it: every filter narrows. */
export interface TaskColumnFilter {
  /** Absent is every project. */
  projectIds?: readonly string[];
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
 * key made, instead of making a second one.
 */
export type TaskInsertOutcome = TaskPlaceOutcome | { existingId: string };

/** `version-conflict` when the writer named a version the row no longer holds; nothing changed. */
export type TaskWriteOutcome = 'saved' | 'version-conflict';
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
  /** Every task matching the filter, in board order (status, then rank), with its links. */
  findAll(scope: AccessScope, filter: TaskListFilter): Promise<TaskEntity[]>;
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
  /** Write the fields a person edits: title, notes, due date and time, project, milestone, blocked. */
  saveFields(task: TaskEntity): Promise<TaskWriteOutcome>;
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
  detach(task: TaskEntity, sessionId: string): Promise<void>;
}
