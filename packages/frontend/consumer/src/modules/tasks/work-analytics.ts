import type { WorkNoCostReason } from '@oppenheimer/shared';
/** What a Work read asks for: days in the reader's calendar and their timezone. */
export interface WorkAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
}

/** A duration's median and 75th percentile, in hours; `null` when none was measured. */
export interface WorkDuration {
  medianHours: number | null;
  p75Hours: number | null;
  count: number;
}

/** A page of the open milestones over the Work tab's range: `page` is 1-based. */
export interface WorkMilestonesQuery extends WorkAnalyticsQuery {
  page: number;
  limit: number;
}

export interface WorkStageWeek {
  /** The Monday that opens the week. */
  weekStart: string;
  /** Median hours of the tasks that left each column that week; `null` for none. */
  todo: number | null;
  doing: number | null;
  review: number | null;
  moves: number;
}

export interface WorkMilestone {
  milestoneId: string;
  name: string;
  projectId: string;
  done: number;
  total: number;
  targetDate: string | null;
  /** When it reaches 100% at the last four weeks' pace; `null` with no pace. */
  projectedDate: string | null;
  late: boolean;
  pacePerWeek: number;
}

/** One page of the open milestones, late ones first, with where it sits in the whole. */
export interface WorkMilestonePage {
  rows: WorkMilestone[];
  /** Open milestones in all, every page. */
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
  limit: number;
  pages: number;
}

export interface WorkTodoDay {
  day: string;
  /** `null` before TODO days were logged: not measured, not none. */
  planned: number | null;
  done: number | null;
}

/** A project's or a milestone's row of the table. */
export interface WorkRow {
  id: string;
  /** A milestone's name; `null` for a project, and for a deleted milestone. */
  name: string | null;
  projectId: string | null;
  completed: number;
  cycleTime: WorkDuration;
  reopened: number;
  slipped: number;
  attendedSeconds: number;
  tokens: number;
  costUsd: number | null;
  costPerCompletedUsd: number | null;
}

export type WorkCostReason = WorkNoCostReason;

/**
 * Analytics' Work tab over a range: how tasks, milestones and the To do list
 * moved, from Plan's log. Day series are in the order of `days`, week series
 * in the order of `weeks`.
 */
export interface WorkAnalytics {
  from: string;
  to: string;
  days: string[];
  weeks: string[];
  tiles: {
    completed: number;
    created: number;
    cycleTime: WorkDuration;
    reopened: number;
    blockedNow: number;
    onTime: { onTime: number; withDueDate: number };
    doneByAgents: number;
    costPerCompleted: { costUsd: number | null; reason: WorkCostReason | null };
  };
  createdByDay: number[];
  completedByPersonByDay: number[];
  completedByAgentByDay: number[];
  stages: WorkStageWeek[];
  /** Milestones with tasks not all done, whatever the range; listed a page at a time on their own. */
  openMilestones: number;
  /** The first day TODO days were logged; `null` for none yet. */
  todoMeasuredFrom: string | null;
  todo: WorkTodoDay[];
  projects: WorkRow[];
  milestoneRows: WorkRow[];
}
