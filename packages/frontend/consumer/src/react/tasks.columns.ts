'use client';

import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import { type BoardFilter, isInColumn, type TaskColumnPage } from '../modules/tasks/board';
import { compareRank, type TaskEntity } from '../modules/tasks/task.entity';
import type { TaskWalk } from '../modules/tasks/task-list';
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

/** Every walk of the task list the client holds, with what it holds. */
function heldWalks(queryClient: QueryClient): [QueryKey, TaskWalk][] {
  return queryClient
    .getQueriesData<TaskWalk>({ queryKey: tasksKeys.walks() })
    .flatMap(([key, data]) => (data ? [[key, data]] : []));
}

/** Every single task the client holds (`null` for one it read as gone). */
function heldDetails(queryClient: QueryClient): [QueryKey, TaskEntity | null][] {
  return queryClient
    .getQueriesData<TaskEntity | null>({ queryKey: tasksKeys.details() })
    .flatMap(([key, data]) => (data !== undefined ? [[key, data]] : []));
}

/** Every task the client holds, from every walk, single read and column read. */
export function knownTasks(queryClient: QueryClient): TaskEntity[] {
  const byId = new Map<string, TaskEntity>();
  const hold = (task: TaskEntity) => {
    if (!byId.has(task.id)) byId.set(task.id, task);
  };
  for (const [, task] of heldDetails(queryClient)) if (task) hold(task);
  for (const [, walk] of heldWalks(queryClient)) walk.tasks.forEach(hold);
  for (const [, data] of heldColumns(queryClient)) {
    for (const page of data.pages) page.tasks.forEach(hold);
  }
  for (const [, placed] of queryClient.getQueriesData<TaskEntity[]>({
    queryKey: tasksKeys.placed(),
  })) {
    placed?.forEach(hold);
  }
  return [...byId.values()];
}

/** Whether the client holds any read of the board's tasks: a walk, a task or a column. */
export function holdsBoard(queryClient: QueryClient): boolean {
  return (
    heldWalks(queryClient).length > 0 ||
    heldDetails(queryClient).length > 0 ||
    heldColumns(queryClient).length > 0
  );
}

/** The task as the client holds it, wherever it read it. */
export function knownTask(queryClient: QueryClient, id: string): TaskEntity | undefined {
  return knownTasks(queryClient).find((task) => task.id === id);
}

/**
 * Cancels every board read in flight that already holds data, each walk,
 * single task and column, so an answer from before a write cannot land on
 * top of it. A first read is left alone: its section is still waiting for it.
 */
export async function cancelBoardReads(queryClient: QueryClient): Promise<void> {
  const keys: QueryKey[] = [
    ...heldColumns(queryClient).map(([key]) => key),
    ...heldWalks(queryClient).map(([key]) => key),
    ...heldDetails(queryClient).map(([key]) => key),
  ];
  await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey, exact: true })));
}

/**
 * Writes `now` in place of the task `id` in every walk that holds it, and
 * as its single read when the client holds one; `null` takes it out of the
 * walks and reads it as gone. Answers the walks that do not hold it: whether
 * the task now belongs to one of those is the server's to say (a task put on
 * a day of To do, a new one due in a calendar's window), so the caller reads
 * them again. A walk that holds it keeps it where it is, so a card dropped
 * and still waiting for its own answer is not put back by a read. A single
 * read the client does not hold is not written: nothing asked for it.
 */
export function placeInReads(
  queryClient: QueryClient,
  id: string,
  now: TaskEntity | null,
): QueryKey[] {
  const without: QueryKey[] = [];
  for (const [key, walk] of heldWalks(queryClient)) {
    if (!walk.tasks.some((task) => task.id === id)) {
      without.push(key);
      continue;
    }
    const tasks = now
      ? walk.tasks.map((task) => (task.id === id ? now : task))
      : walk.tasks.filter((task) => task.id !== id);
    queryClient.setQueryData<TaskWalk>(key, { ...walk, tasks });
  }
  if (queryClient.getQueryData(tasksKeys.detail(id)) !== undefined) {
    queryClient.setQueryData<TaskEntity | null>(tasksKeys.detail(id), now);
  }
  return without;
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
  // Required, never defaulted: the caller reads it before it writes the walks
  // and the single read, and a default read after that write would find `now`
  // itself, so a new card would look as if it had been in the column all along.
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
