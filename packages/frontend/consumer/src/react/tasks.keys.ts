'use client';

import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import type { BoardFilter } from '../modules/tasks/board';
import type { PlanStatsQuery } from '../modules/tasks/plan-stats';
import type { WorkAnalyticsQuery, WorkMilestonesQuery } from '../modules/tasks/work-analytics';

/**
 * Three reads of the board's tasks, all under `lists()`, so a change to a task
 * (and the workspace's `task.changed`) refreshes all three: `list()`, every
 * task of the workspace, which To do, the calendar and the dialogs read (a
 * session's tasks are a `select` over it); `column(status, filter)`, one board
 * column read a page at a time, as the board narrows it; and
 * `countsOf(filter, today)`, the board header's counts, counted by the API.
 * `list()` is `lists()` itself, so a write to it is exact, never a prefix.
 *
 * `placedIn(status, filter)` is not a read: it holds the cards this client
 * wrote into a column past the pages it has read (`tasks.columns.ts`), so a
 * refetch of those pages does not take them off the board. It sits outside
 * `lists()` on purpose: a task change refetches the pages, never these.
 */
export const tasksKeys = {
  all: ['tasks'] as const,
  lists: () => [...tasksKeys.all, 'list'] as const,
  list: () => [...tasksKeys.lists()] as const,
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
  stats: () => [...tasksKeys.all, 'stats'] as const,
  statsOf: (query: PlanStatsQuery) => [...tasksKeys.stats(), query] as const,
  work: () => [...tasksKeys.all, 'work'] as const,
  workOf: (query: WorkAnalyticsQuery) => [...tasksKeys.work(), query] as const,
  workMilestonesOf: (query: WorkMilestonesQuery) =>
    [...tasksKeys.work(), 'milestones', query] as const,
};
