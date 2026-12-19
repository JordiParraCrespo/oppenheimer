'use client';

import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { type BoardFilter, isInColumn, type TaskColumnPage } from '../modules/tasks/board';
import { compareRank, type TaskEntity } from '../modules/tasks/task.entity';
import { tasksKeys } from './tasks.keys';

/** A board column as the cache holds it: the pages read so far, each with its cursor. */
export type TaskColumnData = InfiniteData<TaskColumnPage, string | null>;

type ColumnKey = ReturnType<typeof tasksKeys.column>;

/**
 * The cards a column's pages hold, in board order, each once. A card written
 * into the pages by this client (a drop, a create, an answer) sits where its
 * rank says even when the page after it is read later, and a card a later page
 * also holds is drawn once.
 */
export function columnTasksOf(data: TaskColumnData): TaskEntity[] {
  const byId = new Map<string, TaskEntity>();
  for (const page of data.pages) {
    for (const task of page.tasks) if (!byId.has(task.id)) byId.set(task.id, task);
  }
  return [...byId.values()].sort(compareRank);
}

/** How many cards the whole column holds: the latest page's count, with this client's writes. */
export function columnTotalOf(data: TaskColumnData): number {
  return data.pages[data.pages.length - 1]?.total ?? 0;
}

/** Every column the client holds, with what it holds. */
function heldColumns(queryClient: QueryClient): [ColumnKey, TaskColumnData][] {
  return queryClient
    .getQueriesData<TaskColumnData>({ queryKey: tasksKeys.columns() })
    .flatMap(([key, data]) => (data ? [[key as unknown as ColumnKey, data]] : []));
}

/** Every task the client holds, from the whole list and from every column read. */
export function knownTasks(queryClient: QueryClient): TaskEntity[] {
  const list = queryClient.getQueryData<TaskEntity[]>(tasksKeys.list()) ?? [];
  const byId = new Map(list.map((task) => [task.id, task]));
  for (const [, data] of heldColumns(queryClient)) {
    for (const page of data.pages) {
      for (const task of page.tasks) if (!byId.has(task.id)) byId.set(task.id, task);
    }
  }
  return [...byId.values()];
}

/** Whether the client holds any read of the board: the whole list or a column. */
export function holdsBoard(queryClient: QueryClient): boolean {
  return (
    queryClient.getQueryData(tasksKeys.list()) !== undefined || heldColumns(queryClient).length > 0
  );
}

/** The task as the client holds it, wherever it read it. */
export function knownTask(queryClient: QueryClient, id: string): TaskEntity | undefined {
  return knownTasks(queryClient).find((task) => task.id === id);
}

/**
 * Cancels every board read in flight that already holds data, the whole list
 * and each column, so an answer from before a write cannot land on top of it.
 * A first read is left alone: its section is still waiting for it.
 */
export async function cancelBoardReads(queryClient: QueryClient): Promise<void> {
  const keys: QueryKey[] = heldColumns(queryClient).map(([key]) => key);
  if (queryClient.getQueryData(tasksKeys.list()) !== undefined) keys.push(tasksKeys.list());
  await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey, exact: true })));
}

/**
 * Writes `now` in place of the task `id` in every column the client holds: it
 * leaves each column's pages it was in, enters the pages of each column it now
 * belongs to (status and filter), placed by its rank, and each column's count
 * moves by what left and what came in. `null` removes it.
 *
 * A column counts only the cards it holds: a task that leaves a column whose
 * pages never held it leaves the count as it is, until the column is read again.
 */
export function placeInColumns(queryClient: QueryClient, id: string, now: TaskEntity | null) {
  for (const [key, data] of heldColumns(queryClient)) {
    const [, , , status, filter] = key;
    const entering = now && isInColumn(now, status, filter as BoardFilter) ? now : null;
    const next = rewriteColumn(data, id, entering);
    if (next !== data) queryClient.setQueryData<TaskColumnData>(key, next);
  }
}

function rewriteColumn(data: TaskColumnData, id: string, now: TaskEntity | null): TaskColumnData {
  let held = false;
  const pages = data.pages.map((page) => {
    if (!page.tasks.some((task) => task.id === id)) return page;
    held = true;
    return { ...page, tasks: page.tasks.filter((task) => task.id !== id) };
  });
  if (!held && !now) return data;
  const last = pages.length - 1;
  const delta = (now ? 1 : 0) - (held ? 1 : 0);
  return {
    ...data,
    pages: pages.map((page, index) => ({
      ...page,
      // Order is the rank's (`columnTasksOf`), so the card joins the last page read.
      tasks: now && index === last ? [...page.tasks, now] : page.tasks,
      total: Math.max(0, page.total + delta),
    })),
  };
}
