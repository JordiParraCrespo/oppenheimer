import { assignProps } from '@oppenheimer/frontend-core/kernel';
import {
  TASK_PRIORITIES,
  type TaskOrigin,
  type TaskPriority,
  type TaskStatus,
} from '@oppenheimer/shared/schemas/task';

/** A session on a task: started from it, or linked afterwards. */
export interface TaskSessionLink {
  sessionId: string;
  origin: 'started' | 'linked';
  linkedAt: Date;
}

/** What a {@link TaskEntity} is made from: the fields with a default are optional. */
export type TaskEntityProps = Pick<
  TaskEntity,
  | 'id'
  | 'projectId'
  | 'milestoneId'
  | 'status'
  | 'rank'
  | 'title'
  | 'notes'
  | 'dueDate'
  | 'dueTime'
  | 'completedAt'
  | 'sessions'
  | 'createdAt'
  | 'updatedAt'
> &
  Partial<
    Pick<
      TaskEntity,
      'blockedReason' | 'version' | 'focusDate' | 'origin' | 'triagedAt' | 'priority' | 'offTodo'
    >
  >;

/**
 * A task on Plan's board: work a person asks for, in one of four columns, under
 * a project and maybe one of its milestones. Due dates are calendar days
 * (`YYYY-MM-DD`) read in the viewer's timezone, so the caller says what today
 * is.
 */
export class TaskEntity {
  readonly id!: string;
  readonly projectId!: string;
  readonly milestoneId!: string | null;
  readonly status!: TaskStatus;
  /** Its place in the column; compare byte by byte with {@link compareRank}. */
  readonly rank!: string;
  readonly title!: string;
  readonly notes!: string;
  readonly dueDate!: string | null;
  readonly dueTime!: string | null;
  readonly completedAt!: Date | null;
  readonly sessions!: TaskSessionLink[];
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  /** Why it waits on a person, or null. Done clears it. */
  readonly blockedReason: string | null = null;
  /** Goes up on every write, whoever made it. */
  readonly version: number = 1;
  /** The day it is on To do from, until it is done; apart from when it is due. */
  readonly focusDate: string | null = null;
  /** Who made it: its person, or an agent working for them. */
  readonly origin: TaskOrigin = 'person';
  /** When its person took it up; null while a task an agent made waits in the Inbox. */
  readonly triagedAt: Date | null = null;
  /** How much it matters, or null for none. Never moves it on the board. */
  readonly priority: TaskPriority | null = null;
  /** Taken off To do by its person, its due date included, until planned or rescheduled. */
  readonly offTodo: boolean = false;

  constructor(props: TaskEntityProps) {
    assignProps(this, props);
  }

  /**
   * A task an agent made that its person has not taken up yet: it waits in
   * Plan's Inbox.
   * A done one is no longer waiting on anyone.
   */
  get awaitsTriage(): boolean {
    return this.origin === 'agent' && this.triagedAt === null && !this.isDone;
  }

  get isDone(): boolean {
    return this.status === 'done';
  }

  get isBlocked(): boolean {
    return !this.isDone && this.blockedReason !== null;
  }

  /** Open and due before `today` (`YYYY-MM-DD`, the viewer's). */
  isOverdue(today: string): boolean {
    return !this.isDone && this.dueDate !== null && this.dueDate < today;
  }

  /** The session the card links to when it has several: the one that started it, else the latest. */
  get primarySessionId(): string | null {
    const started = this.sessions.find((link) => link.origin === 'started');
    return started?.sessionId ?? this.sessions.at(-1)?.sessionId ?? null;
  }
}

/** The board's order: byte order of the rank, as the API sorts it. */
export function compareRank(a: TaskEntity, b: TaskEntity): number {
  if (a.rank < b.rank) return -1;
  return a.rank > b.rank ? 1 : 0;
}

/**
 * Most important first, a task with no priority last; ties keep the order
 * they came in. For lists sorted by priority, never the board's columns.
 */
export function comparePriority(a: TaskEntity, b: TaskEntity): number {
  return priorityOrder(a.priority) - priorityOrder(b.priority);
}

function priorityOrder(priority: TaskPriority | null): number {
  return priority === null ? TASK_PRIORITIES.length : TASK_PRIORITIES.indexOf(priority);
}

/** A milestone over a project's tasks, with how far it is. */
export class MilestoneEntity {
  constructor(
    public readonly id: string,
    public readonly projectId: string,
    public readonly name: string,
    /** The day it starts; on or before `targetDate` when both are set. */
    public readonly startDate: string | null,
    /** The day it ends. */
    public readonly targetDate: string | null,
    public readonly doneCount: number,
    public readonly totalCount: number,
    public readonly createdAt: Date,
  ) {}

  /** 0 to 100; a milestone with no tasks is at 0. */
  get percent(): number {
    return this.totalCount ? Math.round((this.doneCount / this.totalCount) * 100) : 0;
  }

  get isComplete(): boolean {
    return this.totalCount > 0 && this.doneCount === this.totalCount;
  }
}

/** What the milestones list narrows to, a page at a time. */
export interface MilestoneListFilter {
  /** Only this project's. */
  projectId?: string;
  /** Only these projects'. */
  projectIds?: readonly string[];
  /** A name the API matches literally. */
  q?: string;
  /** The previous page's `next`; the first page without it. */
  cursor?: string;
  /** Milestones per page; the API's default without it. */
  limit?: number;
}

/** One page of the milestones, oldest first; `next` asks for the page after it. */
export interface MilestonePage {
  items: MilestoneEntity[];
  total: number;
  next: string | null;
}

/** Every milestone a walk read, and why it ended before the last page (`null` when it did not). */
export interface MilestoneWalk {
  items: MilestoneEntity[];
  stoppedShort: Error | null;
}

/** What the task dialog and the inline composer send. */
export interface TaskInput {
  title: string;
  notes?: string;
  status?: TaskStatus;
  projectId?: string;
  milestoneId?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  /** The day it is on To do from; `null` takes it off. */
  focusDate?: string | null;
  /** `true` takes it off To do; a new TODO day or due date puts it back. */
  offTodo?: boolean;
  /** `null` takes the priority off. */
  priority?: TaskPriority | null;
  /** Marks the task blocked and says why; `null` unblocks it. */
  blockedReason?: string | null;
}

/**
 * A column change: first when `afterTaskId` is null, directly after that task
 * otherwise, or after the column's last task with `position: 'end'`, which a
 * board that has read only some of a column's pages can still name.
 */
export type TaskMove =
  | { status: TaskStatus; afterTaskId: string | null; position?: undefined }
  | { status: TaskStatus; position: 'end'; afterTaskId?: undefined };

/** What `POST /tasks/{id}/move` is sent for `move`: one place, never both. */
export function moveBodyOf(move: TaskMove): TaskMove {
  return move.position === 'end'
    ? { status: move.status, position: 'end' }
    : { status: move.status, afterTaskId: move.afterTaskId };
}

export interface MilestoneInput {
  name: string;
  projectId: string;
  startDate?: string | null;
  targetDate?: string | null;
}

/**
 * What a read of the task list narrows it to, as `GET /tasks` takes it:
 * every field set narrows, none is every task (read a page at a time).
 */
export interface TaskFilter {
  projectId?: string;
  milestoneId?: string;
  sessionId?: string;
  dueFrom?: string;
  dueTo?: string;
  /** Only these columns. */
  statuses?: readonly TaskStatus[];
  /** Waiting on a person, or not. */
  blocked?: boolean;
  /** Waiting on a person or in progress, a project page's; or neither. */
  blockedOrDoing?: boolean;
  /** An agent's tasks their person has not taken up, not done: the Inbox's. */
  awaitingTriage?: boolean;
  /**
   * What To do may list on `day`: the reader's `today` and zone say what is
   * carried, overdue and ticked done that day. The console decides the
   * list from what this answers (`todoEntries` in the web app).
   */
  todo?: { day: string; today: string; timeZone: string };
}
