'use client';

import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import type { BoardFilter } from '../modules/tasks/board';
import type { PlanStatsQuery } from '../modules/tasks/plan-stats';
import type { TaskFilter } from '../modules/tasks/task.entity';
import type { WorkAnalyticsQuery, WorkMilestonesQuery } from '../modules/tasks/work-analytics';

/**
 * A milestone picker's search: the projects it narrows to (absent is every
 * project) and the settled text typed.
 */
export interface MilestoneSearch {
  projectIds?: readonly string[];
  term: string;
}

/**
 * The reads of the board's tasks, all under `lists()`, so a change to a task
 * (and the workspace's `task.changed`) refreshes every one. None of them is
 * every task of the workspace: each asks the API for what one screen draws.
 * `walk(filter)` is the tasks a filter keeps, walked page by page (a
 * calendar's window, a day of To do, the Inbox's, Add tasks' open ones, a
 * project's); `detail(id)` is one task (its dialog, Start session);
 * `breakdown()` is the tasks counted per project and milestone (the filter
 * row, the timeline); `column(status, filter)` is one board column read a
 * page at a time, as the board narrows it; and `countsOf(filter, today)` is
 * the board header's counts, counted by the API.
 *
 * `placedIn(status, filter)` is not a read: it holds the cards this client
 * wrote into a column past the pages it has read (`tasks.columns.ts`), so a
 * refetch of those pages does not take them off the board. It sits outside
 * `lists()` on purpose: a task change refetches the pages, never these.
 */
export const tasksKeys = {
  all: ['tasks'] as const,
  lists: () => [...tasksKeys.all, 'list'] as const,
  walks: () => [...tasksKeys.lists(), 'walk'] as const,
  walk: (filter: TaskFilter) => [...tasksKeys.walks(), filter] as const,
  details: () => [...tasksKeys.lists(), 'detail'] as const,
  detail: (id: string) => [...tasksKeys.details(), id] as const,
  breakdown: () => [...tasksKeys.lists(), 'breakdown'] as const,
  columns: () => [...tasksKeys.lists(), 'column'] as const,
  column: (status: TaskStatus, filter: BoardFilter) =>
    [...tasksKeys.columns(), status, filter] as const,
  counts: () => [...tasksKeys.lists(), 'counts'] as const,
  countsOf: (filter: BoardFilter, today: string) => [...tasksKeys.counts(), filter, today] as const,
  placed: () => [...tasksKeys.all, 'placed'] as const,
  placedIn: (status: TaskStatus, filter: BoardFilter) =>
    [...tasksKeys.placed(), status, filter] as const,
  milestones: () => [...tasksKeys.all, 'milestones'] as const,
  milestoneList: () => [...tasksKeys.milestones(), 'list'] as const,
  /** One project's milestones, walked on the API by its id. */
  projectMilestones: (projectId: string) =>
    [...tasksKeys.milestones(), 'project', projectId] as const,
  milestoneOptions: (search: MilestoneSearch) =>
    [...tasksKeys.milestones(), 'options', search] as const,
  milestoneDetails: () => [...tasksKeys.milestones(), 'detail'] as const,
  milestoneDetail: (id: string | undefined) => [...tasksKeys.milestoneDetails(), id] as const,
  stats: () => [...tasksKeys.all, 'stats'] as const,
  statsOf: (query: PlanStatsQuery) => [...tasksKeys.stats(), query] as const,
  work: () => [...tasksKeys.all, 'work'] as const,
  workOf: (query: WorkAnalyticsQuery) => [...tasksKeys.work(), query] as const,
  workMilestonesOf: (query: WorkMilestonesQuery) =>
    [...tasksKeys.work(), 'milestones', query] as const,
};
