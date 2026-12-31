import type { OrganizationId, ProjectId, SessionId, TaskId, TaskStatus } from '@oppenheimer/shared';

/** One workspace's range, in calendar days of `timeZone`, for one project or all. */
export interface WorkRange {
  organizationId: OrganizationId;
  projectId: ProjectId | null;
  /** `YYYY-MM-DD`, both included. */
  from: string;
  to: string;
  timeZone: string;
}

export interface WorkEventRow {
  taskId: TaskId;
  kind: string;
  projectId: ProjectId;
  milestoneId: string | null;
  actorType: 'user' | 'agent';
  payload: Record<string, unknown>;
  occurredAt: Date;
  /** The day it happened on in the range's zone. */
  day: string;
}

export interface WorkTaskRow {
  id: string;
  projectId: ProjectId;
  milestoneId: string | null;
  status: TaskStatus;
  dueDate: string | null;
  focusDate: string | null;
  offTodo: boolean;
}

/** A session on a task, with the milestone the task is on now. */
export interface WorkSessionLinkRow {
  taskId: TaskId;
  sessionId: SessionId;
  milestoneId: string | null;
}

/**
 * The most ids one statement takes, and the most tasks one batch of the walk
 * follows: every list of ids is read this many at a time, however many the
 * range touches.
 */
export const WORK_ANALYTICS_BATCH = 1_000;

export interface WorkMilestoneNameRow {
  id: string;
  name: string;
  projectId: ProjectId;
}

/** An open milestone, with the tasks completed on it over the four weeks its pace is read from. */
export interface WorkOpenMilestoneRow extends WorkMilestoneNameRow {
  targetDate: string | null;
  done: number;
  total: number;
  completedLastFourWeeks: number;
}

/** One page of the open milestones, and how many there are in all. */
export interface WorkOpenMilestonePage {
  rows: WorkOpenMilestoneRow[];
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
}

/**
 * The Work tab's reads of Plan: the log of the tasks the range touches, those
 * tasks' rows, the tasks of the sessions measured, the milestones and their pace. A read port: it
 * hands out no aggregate. A list of ids of any length is read
 * {@link WORK_ANALYTICS_BATCH} at a time.
 */
export interface WorkAnalyticsReader {
  /**
   * The next `limit` tasks the range touches, in id order after `after` (null
   * for the first): those with an event in the range, and those planned for or
   * due on one of its days (by their row, or by a move of either in the year
   * before). A walk asks again from the last id until a batch comes back short.
   */
  followedTasks(range: WorkRange, after: string | null, limit: number): Promise<string[]>;
  /**
   * Every event, up to the range's end, of the tasks among `ids`, oldest first.
   * Each task's first `rescheduled` and first `focused` after the range's end
   * follow, since their `from` is what the field held through the range when
   * it last changed after it; they are not activity in it.
   */
  taskEvents(range: WorkRange, ids: readonly string[]): Promise<WorkEventRow[]>;
  /** The rows of the workspace's tasks among `ids`; a deleted one is absent. */
  tasks(organizationId: OrganizationId, ids: readonly string[]): Promise<WorkTaskRow[]>;
  /**
   * The tasks each of `sessionIds` is on, one row per task and session,
   * whether or not the task had Plan activity in the range.
   */
  tasksOfSessions(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<WorkSessionLinkRow[]>;
  /** Open tasks blocked now. */
  blockedNow(organizationId: OrganizationId, projectId: ProjectId | null): Promise<number>;
  /** The workspace's milestones among `ids`, with their names and projects; a deleted one is absent. */
  milestones(
    organizationId: OrganizationId,
    ids: readonly string[],
  ): Promise<WorkMilestoneNameRow[]>;
  /** How many milestones, in the project or the workspace, have tasks and some of them not done. */
  openMilestoneCount(organizationId: OrganizationId, projectId: ProjectId | null): Promise<number>;
  /**
   * One page of the open milestones: late ones first (projected past their
   * target at the pace of the four weeks to `range.to`, or with the target
   * passed and no pace), then by target date (none last), name and id, so a
   * milestone sits on one page only. Ordered and cut in SQL.
   */
  openMilestonePage(
    range: Pick<WorkRange, 'organizationId' | 'projectId' | 'to' | 'timeZone'>,
    page: number,
    limit: number,
  ): Promise<WorkOpenMilestonePage>;
  /** Milestones moved to another target in the range, one row a move. */
  retargets(range: WorkRange): Promise<{ projectId: ProjectId; milestoneId: string }[]>;
  /** The day, in `timeZone`, the workspace's first `focused` event happened on; null for none yet. */
  focusLoggedSince(organizationId: OrganizationId, timeZone: string): Promise<string | null>;
}
