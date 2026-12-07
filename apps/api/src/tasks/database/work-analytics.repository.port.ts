import type { TaskStatus } from '@oppenheimer/shared';

/** One workspace's range, in calendar days of `timeZone`, for one project or all. */
export interface WorkRange {
  organizationId: string;
  projectId: string | null;
  /** `YYYY-MM-DD`, both included. */
  from: string;
  to: string;
  timeZone: string;
}

export interface WorkEventRow {
  taskId: string;
  kind: string;
  projectId: string;
  milestoneId: string | null;
  actorType: 'user' | 'agent';
  payload: Record<string, unknown>;
  occurredAt: Date;
  /** The day it happened on in the range's zone. */
  day: string;
}

export interface WorkTaskRow {
  id: string;
  projectId: string;
  milestoneId: string | null;
  status: TaskStatus;
  dueDate: string | null;
  focusDate: string | null;
  offTodo: boolean;
}

/** A session on a task, with the milestone the task is on now. */
export interface WorkSessionLinkRow {
  taskId: string;
  sessionId: string;
  milestoneId: string | null;
}

export interface WorkMilestoneRow {
  id: string;
  name: string;
  projectId: string;
  targetDate: string | null;
  done: number;
  total: number;
}

/**
 * The Work tab's reads of Plan: the log of the tasks the range touches, those
 * tasks' rows, the tasks of the sessions measured, the milestones and their pace. A read port: it
 * hands out no aggregate.
 */
export interface WorkAnalyticsReader {
  /**
   * Every event, up to the range's end, of at most `limit` tasks: those with an
   * event in the range, and those planned for or due on one of its days (by
   * their row, or by a move of either in the year before). Each task's first
   * `rescheduled` and first `focused` after the range's end follow, since their
   * `from` is what the field held through the range when it last changed after
   * it; they are not activity in it. `followed` is how many tasks qualified, so
   * a reader can say it was capped.
   */
  taskEvents(range: WorkRange, limit: number): Promise<{ rows: WorkEventRow[]; followed: number }>;
  /** The rows of the workspace's tasks among `ids`; a deleted one is absent. */
  tasks(organizationId: string, ids: readonly string[]): Promise<WorkTaskRow[]>;
  /**
   * The tasks each of `sessionIds` is on, one row per task and session,
   * whether or not the task had Plan activity in the range.
   */
  tasksOfSessions(
    organizationId: string,
    sessionIds: readonly string[],
  ): Promise<WorkSessionLinkRow[]>;
  /** Open tasks blocked now. */
  blockedNow(organizationId: string, projectId: string | null): Promise<number>;
  /** Milestones with their tasks done and in all, at most `limit`, soonest target first. */
  milestones(
    organizationId: string,
    projectId: string | null,
    limit: number,
  ): Promise<WorkMilestoneRow[]>;
  /** Tasks completed per milestone between `from` and `to`. */
  completedPerMilestone(range: WorkRange): Promise<Map<string, number>>;
  /** Milestones moved to another target in the range, one row a move. */
  retargets(range: WorkRange): Promise<{ projectId: string; milestoneId: string }[]>;
  /** The day, in `timeZone`, the workspace's first `focused` event happened on; null for none yet. */
  focusLoggedSince(organizationId: string, timeZone: string): Promise<string | null>;
}
