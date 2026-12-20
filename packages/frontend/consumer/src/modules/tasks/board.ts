import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import { compareRank, type MilestoneEntity, type TaskEntity } from './task.entity';

/**
 * What the board is narrowed to: a set of projects (their ids; absent is All
 * projects, empty is none) and a milestone, either or neither.
 */
export interface BoardFilter {
  projectIds?: readonly string[];
  milestoneId?: string;
}

/** The one project the board is narrowed to, when it is narrowed to exactly one. */
export function soleProjectOf(filter: BoardFilter): string | undefined {
  return filter.projectIds?.length === 1 ? filter.projectIds[0] : undefined;
}

/**
 * Where a task added from the board is filed: a milestone brings its own project
 * (the API refuses a project that disagrees with it), else the first project the
 * board is filtered to (so the task stays in view), else the workspace's
 * Unassigned one. A filtered milestone the list does not
 * have (deleted, or not refetched yet) is sent without a project, so the API
 * files under its project or says it is gone, rather than the task quietly
 * landing elsewhere.
 */
export function filingOf(
  filter: BoardFilter,
  milestones: readonly Pick<MilestoneEntity, 'id' | 'projectId'>[],
  unassignedId: string | undefined,
): { projectId: string | undefined; milestoneId: string | null } {
  const milestone = filter.milestoneId
    ? milestones.find((row) => row.id === filter.milestoneId)
    : undefined;
  return {
    projectId: filter.milestoneId ? milestone?.projectId : filter.projectIds?.[0] || unassignedId,
    milestoneId: filter.milestoneId ?? null,
  };
}

/**
 * One page of a board column as the API answers it: its cards in board order,
 * how many the whole column holds under the same filter, and the cursor for
 * the next page (null on the last).
 */
export interface TaskColumnPage {
  tasks: TaskEntity[];
  total: number;
  nextCursor: string | null;
}

/** Whether `task` is a card of the `status` column of a board narrowed by `filter`. */
export function isInColumn(task: TaskEntity, status: TaskStatus, filter: BoardFilter): boolean {
  return task.status === status && passes(task, filter);
}

function passes(task: TaskEntity, filter: BoardFilter): boolean {
  return (
    (!filter.projectIds || filter.projectIds.includes(task.projectId)) &&
    (!filter.milestoneId || task.milestoneId === filter.milestoneId)
  );
}

/** One column's cards, in board order. */
export function columnOf(tasks: readonly TaskEntity[], status: TaskStatus, filter: BoardFilter) {
  return tasks.filter((task) => task.status === status && passes(task, filter)).sort(compareRank);
}

/** The board header's counts: open, in progress, done and overdue, under the board's filter. */
export interface BoardCounts {
  open: number;
  doing: number;
  done: number;
  overdue: number;
}

/**
 * Where a card dropped at `index` of a column lands: after the card above it, or
 * first. The moved card is not one of `column`'s rows.
 */
export function afterTaskIdFor(column: readonly TaskEntity[], index: number): string | null {
  return index > 0 ? (column[index - 1]?.id ?? null) : null;
}
