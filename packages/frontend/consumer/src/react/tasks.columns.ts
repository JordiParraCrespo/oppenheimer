'use client';

import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { type BoardFilter, isInColumn, type TaskColumnPage } from '../modules/tasks/board';
import { compareRank, type TaskEntity } from '../modules/tasks/task.entity';
import { tasksKeys } from './tasks.keys';

/** A board column as the cache holds it: the pages read so far, each with its cursor. */
export type TaskColumnData = InfiniteData<TaskColumnPage, string | null>;

type ColumnKey = ReturnType<typeof tasksKeys.column>;

/**
 * The cards a column draws, in board order, each once: what its pages hold,
 * then the cards this client placed past them (`placed`, see `placeInColumns`)
 * that no page holds yet. A card written into the pages by this client (a
 * drop, a create, an answer) sits where its rank says even when the page after
 * it is read later, and a card a later page also holds is drawn once. A placed
 * card whose rank the pages have passed without holding it is not drawn: the
 * server has it elsewhere.
 */
export function columnTasksOf(
  data: TaskColumnData,
  placed: readonly TaskEntity[] = [],
): TaskEntity[] {
  const byId = new Map<string, TaskEntity>();
  for (const page of data.pages) {
    for (const task of page.tasks) if (!byId.has(task.id)) byId.set(task.id, task);
  }
  const last = lastRankOf(data);
  for (const task of placed) {
    if (!byId.has(task.id) && task.rank > last) byId.set(task.id, task);
  }
  return [...byId.values()].sort(compareRank);
}

/** The highest rank the column's pages hold (`''` for none). */
function lastRankOf(data: TaskColumnData, except?: string): string {
  let last = '';
  for (const page of data.pages) {
    for (const task of page.tasks) if (task.id !== except && task.rank > last) last = task.rank;
  }
  return last;
}

/** Whether the server has more of the column than its pages hold. */
function hasMoreThan(data: TaskColumnData): boolean {
  return (data.pages[data.pages.length - 1]?.nextCursor ?? null) !== null;
}

/** The cards this client placed in a column past the pages it read. */
export function placedIn(queryClient: QueryClient, key: ReturnType<typeof tasksKeys.placedIn>) {
  return queryClient.getQueryData<TaskEntity[]>(key) ?? NOTHING_PLACED;
}

const NOTHING_PLACED: TaskEntity[] = [];

/**
 * A page of a column has been read: the cards placed past the pages that it
 * holds are its own now, and once a page is the column's last, nothing is past
 * the pages, so every placed card goes.
 */
export function pagesReached(
  queryClient: QueryClient,
  key: ReturnType<typeof tasksKeys.placedIn>,
  page: TaskColumnPage,
) {
  const placed = placedIn(queryClient, key);
  if (placed.length === 0) return;
  const read = new Set(page.tasks.map((task) => task.id));
  const kept = page.nextCursor === null ? [] : placed.filter((task) => !read.has(task.id));
  if (kept.length !== placed.length) queryClient.setQueryData<TaskEntity[]>(key, kept);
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
  for (const [, placed] of queryClient.getQueriesData<TaskEntity[]>({
    queryKey: tasksKeys.placed(),
  })) {
    for (const task of placed ?? []) if (!byId.has(task.id)) byId.set(task.id, task);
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
 * leaves each column it was in, enters each column it now belongs to (status
 * and filter), placed by its rank, and each column's count moves only when the
 * card changes column. `null` removes it. `before` is the card as the client
 * held it before this write.
 *
 * A card that enters a column past the pages read (Add task at the foot, Move
 * to, a drop under the last card loaded, while the column has more pages) is
 * also kept in `placedIn` for that column, so the refetch that follows the
 * write, which reads the same pages again and ends before it, does not take it
 * off the board; the page that holds it, or the card leaving, lets it go. A
 * card already in the column past the pages (edited in its dialog) stays
 * where it is, unread and uncounted again.
 */
export function placeInColumns(
  queryClient: QueryClient,
  id: string,
  now: TaskEntity | null,
  // Required, never defaulted: the caller reads it before it writes the whole
  // list, and a default read after that write would find `now` itself, so a
  // new card would look as if it had been in the column all along.
  before: TaskEntity | undefined,
) {
  for (const [key, data] of heldColumns(queryClient)) {
    const [, , , status, filter] = key;
    const inColumn = (task: TaskEntity) => isInColumn(task, status, filter as BoardFilter);
    const placedKey = tasksKeys.placedIn(status, filter as BoardFilter);
    const placement = placementIn(
      data,
      placedIn(queryClient, placedKey),
      id,
      before,
      now,
      inColumn,
    );
    const next = rewriteColumn(data, id, placement.drawn, placement.delta);
    if (next !== data) queryClient.setQueryData<TaskColumnData>(key, next);
    if (placement.placed) queryClient.setQueryData<TaskEntity[]>(placedKey, placement.placed);
  }
}

/**
 * What one column the client holds does with the task `id`: the card it draws
 * (null: none), how its count moves, and the cards kept past its pages when
 * they change (null: as they are).
 */
interface Placement {
  drawn: TaskEntity | null;
  delta: number;
  placed: TaskEntity[] | null;
}

/** `placeInColumns` for one column, decided from what it holds; it writes nothing. */
function placementIn(
  data: TaskColumnData,
  placed: readonly TaskEntity[],
  id: string,
  before: TaskEntity | undefined,
  now: TaskEntity | null,
  inColumn: (task: TaskEntity) => boolean,
): Placement {
  const held = data.pages.some((page) => page.tasks.some((task) => task.id === id));
  const wasPlaced = placed.some((task) => task.id === id);
  const wasIn = held || wasPlaced || (before !== undefined && inColumn(before));
  const entering = now && inColumn(now) ? now : null;
  const delta = (entering ? 1 : 0) - (wasIn ? 1 : 0);
  const rest = placed.filter((task) => task.id !== id);
  const letGo = wasPlaced ? rest : null;

  // Leaving the column, or never in it: it is drawn nowhere here.
  if (!entering) return { drawn: null, delta, placed: letGo };
  // Within the pages read, or the column has no more: it is drawn by its rank.
  if (!hasMoreThan(data) || entering.rank <= lastRankOf(data, id)) {
    return { drawn: entering, delta, placed: letGo };
  }
  // Past the pages, where it already was and the client never drew it (edited
  // in its dialog): it stays unread and uncounted.
  if (wasIn && !held && !wasPlaced) return { drawn: null, delta, placed: null };
  // Past the pages, arriving or drawn already: drawn, and kept so the refetch
  // that ends before it does not take it off the board.
  return { drawn: entering, delta, placed: [...rest, entering] };
}

function rewriteColumn(
  data: TaskColumnData,
  id: string,
  now: TaskEntity | null,
  delta: number,
): TaskColumnData {
  let held = false;
  const pages = data.pages.map((page) => {
    if (!page.tasks.some((task) => task.id === id)) return page;
    held = true;
    return { ...page, tasks: page.tasks.filter((task) => task.id !== id) };
  });
  if (!held && !now && delta === 0) return data;
  const last = pages.length - 1;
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
