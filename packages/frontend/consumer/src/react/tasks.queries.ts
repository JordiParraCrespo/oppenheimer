import { tabAccountId, viewerTimeZone } from '@oppenheimer/frontend-core';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';

('use client');

import {
  shareEntities,
  useQuery,
  useSuspenseInfiniteQuery,
  useSuspenseQueries,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import {
  infiniteQueryOptions,
  keepPreviousData,
  matchQuery,
  type QueryClient,
  skipToken,
  type UseMutationOptions,
  type UseQueryOptions,
  type UseSuspenseInfiniteQueryResult,
  useInfiniteQuery,
  useMutation,
  usePrefetchInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { BoardCounts, BoardFilter, TaskColumnPage } from '../modules/tasks/board';
import type { PlanStats, PlanStatsQuery } from '../modules/tasks/plan-stats';
import {
  type MilestoneEntity,
  type MilestoneInput,
  type MilestonePage,
  type MilestoneWalk,
  TaskEntity,
  type TaskFilter,
  type TaskInput,
  type TaskMove,
} from '../modules/tasks/task.entity';
import type { TaskBreakdown, TaskWalk } from '../modules/tasks/task-list';
import type { StartedTaskSession, StartTaskSessionInput } from '../modules/tasks/tasks.repository';
import type {
  WorkAnalytics,
  WorkAnalyticsQuery,
  WorkMilestonePage,
  WorkMilestonesQuery,
} from '../modules/tasks/work-analytics';
import { useConsumerApp } from './context';
import { useHostListQuery, useHostPresencePoll } from './hosts.queries';
import { usePollWhile } from './live-poll';
import { mutation } from './mutation';
import { useProjectListQuery, useProjectOrGoneQuery } from './projects.queries';
import { seedDetails } from './seed-details';
import { sessionsKeys } from './sessions.keys';
import { useSessionListPoll, useSessionListQuery } from './sessions.queries';
import {
  cancelBoardReads,
  columnTasksOf,
  columnTotalOf,
  holdsBoard,
  knownTask,
  knownTasks,
  pagesReached,
  placedIn,
  placeInColumns,
  placeInReads,
  type TaskColumnData,
} from './tasks.columns';
import { type MilestoneSearch, tasksKeys } from './tasks.keys';

/**
 * The tasks `filter` keeps, walked page by page (`TaskWalk`): for a read
 * narrowed to what one screen draws, never the whole list. Pass `select`
 * for less than the walk. A walk that stopped short says so in its
 * `stoppedShort`, for the screen to say beside what it drew.
 */
export function useTaskWalk<TData = TaskWalk>(
  filter: TaskFilter,
  options?: Omit<UseQueryOptions<TaskWalk, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<TaskWalk, Error, TData>({ ...useTaskWalkQuery(filter), ...options });
}

/** A walk's read, for every hook over it: the key and the fetch, once. */
export function useTaskWalkQuery(filter: TaskFilter) {
  const app = useConsumerApp();
  return { queryKey: tasksKeys.walk(filter), queryFn: () => app.tasks.findEvery(filter) };
}

/**
 * One task's read: the task, or null once it is gone. With no id (a dialog
 * making a new task) it asks nothing and is null.
 */
function useTaskDetailQuery(id: string | undefined) {
  const app = useConsumerApp();
  return {
    queryKey: tasksKeys.detail(id ?? ''),
    queryFn: (): Promise<TaskEntity | null> => (id ? app.tasks.findOne(id) : Promise.resolve(null)),
  };
}

/**
 * One task, or `null` when it is gone (deleted, or never the caller's): the
 * phone's task screen.
 */
export function useTask(id: string) {
  return useQuery<TaskEntity | null>(useTaskDetailQuery(id));
}

/** The tasks counted per project and per milestone by the API; `select` for less. */
export function useTaskBreakdown<TData = TaskBreakdown>(
  options?: Omit<UseQueryOptions<TaskBreakdown, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<TaskBreakdown, Error, TData>({ ...useTaskBreakdownQuery(), ...options });
}

function useTaskBreakdownQuery() {
  const app = useConsumerApp();
  return { queryKey: tasksKeys.breakdown(), queryFn: () => app.tasks.findBreakdown() };
}

/**
 * What To do may list on `day` (`TaskFilter.todo`), with the reader's
 * `today` and zone: the filter of the day's walk.
 */
function todoFilterOf(day: string, today: string): TaskFilter {
  return { todo: { day, today, timeZone: viewerTimeZone() } };
}

/**
 * The tasks To do may list on `day`, asked of the API with the reader's
 * `today` and zone; the console decides the list from them (`todoEntries`).
 * Pass `select` for less than the walk.
 */
export function useTodoTasks<TData = TaskWalk>(
  day: string,
  today: string,
  options?: Omit<UseQueryOptions<TaskWalk, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useTaskWalk(todoFilterOf(day, today), options);
}

/**
 * Start session's three reads under a Suspense `QueryState`: the task, the
 * projects and the hosts with their presence, polled while the dialog is
 * open. They fetch side by side; `task` is null once the task is gone;
 * `error` is the first refetch that failed over data already drawn.
 */
export function useSuspenseStartSession(taskId: string) {
  const [task, projects, hosts] = useSuspenseQueries({
    queries: [
      useTaskDetailQuery(taskId),
      useProjectListQuery(),
      { ...useHostListQuery(), ...useHostPresencePoll(true) },
    ],
  });
  return {
    task: task.data,
    projects: projects.data.items,
    hosts: hosts.data,
    error: task.error ?? projects.error ?? hosts.error,
  };
}

/**
 * The board header's counts (open, in progress, done, overdue) under `filter`,
 * counted by the API against `today`, the reader's day: a page that shows them
 * reads no task. Under `lists()`, so `task.changed` and every settled write
 * read it again.
 */
export function useTaskCounts<TData = BoardCounts>(
  filter: BoardFilter,
  today: string,
  options?: Omit<UseQueryOptions<BoardCounts, Error, TData>, 'queryKey' | 'queryFn'>,
) {
  const app = useConsumerApp();
  return useQuery<BoardCounts, Error, TData>({
    queryKey: tasksKeys.countsOf(filter, today),
    queryFn: () => app.tasks.findCounts(filter, today),
    ...options,
  });
}

/**
 * The milestones of the workspace, with their progress, oldest first, walked a
 * page at a time up to a thousand: what the board, the timeline and a task's
 * card look a milestone up in by id. A walk that ended before the last page
 * keeps what it read; the screens that list every milestone say so through
 * {@link useMilestonesStoppedShort}. A picker searches the API instead
 * ({@link useMilestonePicker}).
 */
export function useMilestones<TData = MilestoneEntity[]>(
  options: { select?: (rows: MilestoneEntity[]) => TData } = {},
) {
  const { select } = options;
  return useQuery<MilestoneWalk, Error, TData>({
    ...useMilestoneListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
  });
}

/**
 * Why the walk of every milestone ended before the last page, or `null`: a
 * later page failed, or the workspace has more than the walk reads.
 */
export function useMilestonesStoppedShort(): Error | null {
  const { data } = useQuery<MilestoneWalk, Error, Error | null>({
    ...useMilestoneListQuery(),
    select: (walk) => walk.stoppedShort,
  });
  return data ?? null;
}

/** A picker's first matches: past them, the reader types more. */
const MILESTONE_OPTIONS_LIMIT = 20;

/**
 * A picker's milestones for `search` (settled): the first
 * {@link MILESTONE_OPTIONS_LIMIT} matches, oldest first, and how many match in
 * all. The answer on screen stays while the next search is on its way.
 */
export function useMilestoneOptions(search: MilestoneSearch = { term: '' }) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useQuery<MilestonePage, Error>({
    queryKey: tasksKeys.milestoneOptions(search),
    queryFn: async () => {
      const askedAt = Date.now();
      const page = await app.tasks.findMilestonePage({
        ...(search.projectIds ? { projectIds: search.projectIds } : {}),
        ...(search.term ? { q: search.term } : {}),
        limit: MILESTONE_OPTIONS_LIMIT,
      });
      seedDetails(queryClient, page.items, tasksKeys.milestoneDetail, askedAt);
      return page;
    },
    placeholderData: keepPreviousData,
  });
}

/**
 * A milestone picker's search, as the reader types, within `projectIds`
 * (absent is every project): `search` takes each change of the typed text,
 * and once typing settles the API is asked for the first matches. `more` is
 * how many match past the ones offered; `failed` is a read that failed, never
 * drawn as no milestones, and `retry` asks again.
 */
export function useMilestonePicker(projectIds?: readonly string[]) {
  const [query, setQuery] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const options = useMilestoneOptions({
    ...(projectIds ? { projectIds } : {}),
    term: query.trim(),
  });
  const milestones = options.data?.items ?? [];
  return {
    search: (text: string) => {
      clearTimeout(timer.current);
      // An emptied field (the popup closing) is the first page at once.
      if (!text.trim()) return setQuery('');
      timer.current = setTimeout(() => setQuery(text), CORE_CONFIG.input.searchDebounceMs);
    },
    /** The settled search the milestones answer; empty for the first page. */
    query: query.trim(),
    milestones,
    more: Math.max(0, (options.data?.total ?? 0) - milestones.length),
    loading: options.isPending,
    failed: options.isError ? options.error : null,
    retry: () => void options.refetch(),
  };
}

/**
 * One milestone, by id, for a reader that draws its own loading: a pick a
 * picker's page does not hold, or the milestone a dialog edits. A list read
 * already holds it, so it renders from there and asks only for one no list
 * has read. Nothing is asked while `id` is undefined.
 */
export function useMilestone(id: string | undefined) {
  const app = useConsumerApp();
  return useQuery<MilestoneEntity, Error>({
    queryKey: tasksKeys.milestoneDetail(id),
    queryFn: id ? () => app.tasks.findMilestone(id) : skipToken,
  });
}

/**
 * The task dialog's reads under a Suspense `QueryState`: the task (when it
 * edits one; `null` once it is gone), the projects it is filed under and the
 * milestones, fetched side by side. `error` is the first refetch that failed
 * over data already drawn.
 */
export function useSuspenseTaskDialog(taskId: string | undefined) {
  const [projects, milestones, task] = useSuspenseQueries({
    queries: [useProjectListQuery(), useMilestoneListQuery(), useTaskDetailQuery(taskId)],
  });
  return {
    task: task.data,
    projects: projects.data.items,
    milestones: milestones.data.items,
    error: projects.error ?? milestones.error ?? task.error,
  };
}

/**
 * The milestones timeline's reads under a Suspense `QueryState`: the
 * projects, the milestones and the tasks counted per project, fetched side
 * by side. `error` is the first refetch that failed over data already drawn.
 */
export function useSuspenseMilestonesTimeline() {
  const [projects, milestones, breakdown] = useSuspenseQueries({
    queries: [useProjectListQuery(), useMilestoneListQuery(), useTaskBreakdownQuery()],
  });
  return {
    projects: projects.data.items,
    milestones: milestones.data.items,
    /** The walk of the milestones ended before its last page: the timeline is not all of them. */
    milestonesStoppedShort: milestones.data.stoppedShort,
    breakdown: breakdown.data,
    error: projects.error ?? milestones.error ?? breakdown.error,
  };
}

/**
 * To do's reads for `day` under a Suspense `QueryState`: the tasks it may
 * list that day (`todoFilterOf`, asked of the API), and what a row names
 * beside its title — its project, its milestone, its session and that
 * session's host — fetched side by side. `stoppedShort` says the day's walk
 * ended before its last page; `error` is the first refetch that failed over
 * data already drawn.
 */
export function useSuspenseTodo(day: string, today: string) {
  const [tasks, projects, milestones, sessions, hosts] = useSuspenseQueries({
    queries: [
      useTaskWalkQuery(todoFilterOf(day, today)),
      useProjectListQuery(),
      useMilestoneListQuery(),
      { ...useSessionListQuery(), ...useSessionListPoll() },
      useHostListQuery(),
    ],
  });
  return {
    tasks: tasks.data.tasks,
    stoppedShort: tasks.data.stoppedShort,
    projects: projects.data.items,
    milestones: milestones.data.items,
    sessions: sessions.data,
    hosts: hosts.data,
    error: tasks.error ?? projects.error ?? milestones.error ?? sessions.error ?? hosts.error,
  };
}

/** The columns Add tasks offers from: every open one. */
const OPEN_TASKS: TaskFilter = { statuses: ['todo', 'doing', 'review'] };

/**
 * Add tasks' reads for `day` under a Suspense `QueryState`: what To do
 * lists that day (which it does not offer again), the open tasks it offers
 * from and the projects they are filed under, fetched side by side.
 * `stoppedShort` says a walk ended before its last page, so the tasks
 * offered are some of them; `error` is the first refetch that failed over
 * data already drawn.
 */
export function useSuspenseAddToDay(day: string, today: string) {
  const [onDay, open, projects] = useSuspenseQueries({
    queries: [
      useTaskWalkQuery(todoFilterOf(day, today)),
      useTaskWalkQuery(OPEN_TASKS),
      useProjectListQuery(),
    ],
  });
  return {
    onDay: onDay.data.tasks,
    open: open.data.tasks,
    stoppedShort: onDay.data.stoppedShort ?? open.data.stoppedShort,
    projects: projects.data.items,
    error: onDay.error ?? open.error ?? projects.error,
  };
}

/**
 * A project's page under a Suspense `QueryState`: its tasks that wait on a
 * person and those in progress that do not, asked of the API, the project
 * itself by its id (`null` once it is gone), and the milestones and sessions
 * the page names, fetched side by side.
 * `stoppedShort` says a walk ended before its last page; `error` is the
 * first refetch that failed over data already drawn.
 */
export function useSuspenseProjectOverview(projectId: string) {
  const [blocked, doing, project, milestones, sessions] = useSuspenseQueries({
    queries: [
      useTaskWalkQuery({ projectId, blocked: true }),
      useTaskWalkQuery({ projectId, statuses: ['doing'], blocked: false }),
      useProjectOrGoneQuery(projectId),
      useMilestoneListQuery(),
      { ...useSessionListQuery(), ...useSessionListPoll() },
    ],
  });
  return {
    blocked: blocked.data.tasks,
    doing: doing.data.tasks,
    stoppedShort: blocked.data.stoppedShort ?? doing.data.stoppedShort,
    project: project.data,
    milestones: milestones.data.items,
    sessions: sessions.data,
    error: blocked.error ?? doing.error ?? project.error ?? milestones.error ?? sessions.error,
  };
}

/** One board column as the board draws it, read a page at a time. */
export interface BoardColumnRead {
  /** The cards read so far, in board order. */
  tasks: TaskEntity[];
  /** How many cards the whole column holds: the column's count. */
  total: number;
  /** Whether a page after the ones read is there to ask for. */
  hasMore: boolean;
  /** Reads the next page; the cards already read stay. */
  showMore: () => void;
  loadingMore: boolean;
  /** The next page's read that failed, for the column to say beside itself with its retry. */
  moreError: Error | null;
}

/** A column's read: its key, its first page and the page after each. */
function useTaskColumnQuery(status: TaskStatus, filter: BoardFilter) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return infiniteQueryOptions<
    TaskColumnPage,
    Error,
    TaskColumnData,
    ReturnType<typeof tasksKeys.column>,
    string | null
  >({
    queryKey: tasksKeys.column(status, filter),
    queryFn: async ({ pageParam }) => {
      const page = await app.tasks.findColumn(status, filter, pageParam ?? undefined);
      pagesReached(queryClient, tasksKeys.placedIn(status, filter), page);
      return page;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * The cards this client placed in a column past its pages (`placeInColumns`),
 * subscribed to so the column draws them as they come and go. Nothing reads
 * them from the server: the read answers what the cache holds.
 */
function usePlacedIn(status: TaskStatus, filter: BoardFilter) {
  const queryClient = useQueryClient();
  const queryKey = tasksKeys.placedIn(status, filter);
  return (
    useQuery<TaskEntity[]>({
      queryKey,
      queryFn: () => placedIn(queryClient, queryKey),
      initialData: () => placedIn(queryClient, queryKey),
      staleTime: Number.POSITIVE_INFINITY,
    }).data ?? NOTHING_PLACED
  );
}

const NOTHING_PLACED: readonly TaskEntity[] = [];

function columnReadOf(
  query: UseSuspenseInfiniteQueryResult<TaskColumnData, Error>,
  placed: readonly TaskEntity[],
): BoardColumnRead {
  return {
    tasks: columnTasksOf(query.data, placed),
    total: columnTotalOf(query.data),
    hasMore: query.hasNextPage,
    showMore: () => {
      if (!query.isFetchingNextPage) void query.fetchNextPage();
    },
    loadingMore: query.isFetchingNextPage,
    moreError: query.isFetchNextPageError ? query.error : null,
  };
}

/**
 * Plan's board under a Suspense `QueryState`: each of the four columns' first
 * page, narrowed as the board is, and what a card names beside its title (its
 * project, milestone, session and host). Every read starts in the same render:
 * the columns are prefetched before anything suspends, so they fetch side by
 * side with the rest. A column's next page is its own `showMore`; `error` is
 * the first refetch that failed over data already drawn.
 */
export function useSuspenseBoardColumns(filter: BoardFilter) {
  const todoQuery = useTaskColumnQuery('todo', filter);
  const doingQuery = useTaskColumnQuery('doing', filter);
  const reviewQuery = useTaskColumnQuery('review', filter);
  const doneQuery = useTaskColumnQuery('done', filter);
  usePrefetchInfiniteQuery(todoQuery);
  usePrefetchInfiniteQuery(doingQuery);
  usePrefetchInfiniteQuery(reviewQuery);
  usePrefetchInfiniteQuery(doneQuery);
  const [projects, milestones, sessions, hosts] = useSuspenseQueries({
    queries: [
      useProjectListQuery(),
      useMilestoneListQuery(),
      { ...useSessionListQuery(), ...useSessionListPoll() },
      useHostListQuery(),
    ],
  });
  const todo = useSuspenseInfiniteQuery(todoQuery);
  const doing = useSuspenseInfiniteQuery(doingQuery);
  const review = useSuspenseInfiniteQuery(reviewQuery);
  const done = useSuspenseInfiniteQuery(doneQuery);
  const placed = {
    todo: usePlacedIn('todo', filter),
    doing: usePlacedIn('doing', filter),
    review: usePlacedIn('review', filter),
    done: usePlacedIn('done', filter),
  };
  const columns: Record<TaskStatus, BoardColumnRead> = {
    todo: columnReadOf(todo, placed.todo),
    doing: columnReadOf(doing, placed.doing),
    review: columnReadOf(review, placed.review),
    done: columnReadOf(done, placed.done),
  };
  const refetchError = [todo, doing, review, done].find((query) => query.isRefetchError)?.error;
  return {
    columns,
    projects: projects.data.items,
    milestones: milestones.data.items,
    sessions: sessions.data,
    hosts: hosts.data,
    error:
      refetchError ?? projects.error ?? milestones.error ?? sessions.error ?? hosts.error ?? null,
  };
}

/**
 * One board column read a page at a time without Suspense (the phone's
 * board): the column as `useSuspenseBoardColumns` draws it once its first
 * page is read. `pending` until then; `failed` when that page failed, never
 * an empty column; a later page that fails is `moreError` and keeps the
 * cards read.
 */
export function useBoardColumn(status: TaskStatus, filter: BoardFilter) {
  const query = useInfiniteQuery({
    ...useTaskColumnQuery(status, filter),
    structuralSharing: shareEntities,
  });
  const placed = usePlacedIn(status, filter);
  const data = query.data;
  return {
    column: data
      ? {
          tasks: columnTasksOf(data, placed),
          total: columnTotalOf(data),
          hasMore: query.hasNextPage,
          showMore: () => {
            if (!query.isFetchingNextPage) void query.fetchNextPage();
          },
          loadingMore: query.isFetchingNextPage,
          moreError: query.isFetchNextPageError ? query.error : null,
        }
      : null,
    pending: query.isPending,
    failed: query.isLoadingError ? query.error : null,
    retry: () => void query.refetch(),
  };
}

/**
 * Plan's statistics for a range under a Suspense `QueryState`: a project's
 * when the query names one. Each range is its own read, so a range picked
 * twice is answered from the cache.
 */
export function useSuspensePlanStats(query: PlanStatsQuery) {
  const app = useConsumerApp();
  return useSuspenseQuery<PlanStats>({
    queryKey: tasksKeys.statsOf(query),
    queryFn: () => app.tasks.findStats(query),
  });
}

/**
 * Analytics' Work tab for a range under a Suspense `QueryState`: a project's
 * when the query names one. Keyed by the range's days, zone and project, so a
 * range picked twice is answered from the cache, and read again every minute
 * while it is on screen, since every range ends today.
 */
export function useSuspenseWorkAnalytics(query: WorkAnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = tasksKeys.workOf(query);
  return useSuspenseQuery<WorkAnalytics>({
    queryKey,
    queryFn: () => app.tasks.findWorkAnalytics(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * One page of the Work tab's open milestones under a Suspense `QueryState`,
 * late ones first. Each range, project and page is its own read, read again
 * every minute while on screen, as the tab is.
 */
export function useSuspenseWorkMilestones(query: WorkMilestonesQuery) {
  const app = useConsumerApp();
  const queryKey = tasksKeys.workMilestonesOf(query);
  return useSuspenseQuery<WorkMilestonePage>({
    queryKey,
    queryFn: () => app.tasks.findWorkMilestones(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/** The milestones read, for every hook over it: the key and the walk, once, each written to its detail. */
function useMilestoneListQuery() {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return {
    queryKey: tasksKeys.milestoneList(),
    queryFn: async () => {
      const askedAt = Date.now();
      const walk = await app.tasks.findEveryMilestone();
      seedDetails(queryClient, walk.items, tasksKeys.milestoneDetail, askedAt);
      return walk;
    },
  };
}

/**
 * The server's answer replaces that task's row on the board, in every walk,
 * its single read and every column read, or removes it on a delete; milestones refetch when
 * a milestone's `doneCount` or `totalCount` can move. `previous` is the row
 * before the write: read from what the client holds unless the caller already
 * drew a provisional one there. A board read already in flight is cancelled
 * first, so an answer from before the write cannot land on top of it. The
 * board's reads are read again after, as the server keeps them
 * (`refetchBoard`), unless `refetchColumns` is false (a run reads them once,
 * at its end).
 */
async function settleTask(
  queryClient: QueryClient,
  id: string,
  task: TaskEntity | null,
  previous = knownTask(queryClient, id),
  refetchColumns = true,
) {
  const boardKnown = holdsBoard(queryClient);
  await cancelBoardReads(queryClient);
  // The card as the board draws it now (a provisional one, after a drop), which the columns' counts start from.
  const drawn = knownTask(queryClient, id);
  const without = placeInReads(queryClient, id, task);
  placeInColumns(queryClient, id, task, drawn);
  // A walk may take the task in now; one it left was written above.
  if (task) {
    for (const queryKey of without) void queryClient.invalidateQueries({ queryKey, exact: true });
  }
  if (!boardKnown || movesMilestoneProgress(previous, task)) {
    void queryClient.invalidateQueries({ queryKey: tasksKeys.milestones() });
  }
  void queryClient.invalidateQueries({ queryKey: tasksKeys.stats() });
  if (refetchColumns) refetchBoard(queryClient);
}

/**
 * The board's columns, its header counts and the tasks counted per project
 * and milestone, read again for what the server keeps. The walks and single
 * reads were written with the server's answer (`settleTask`).
 */
function refetchBoard(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: tasksKeys.columns() });
  void queryClient.invalidateQueries({ queryKey: tasksKeys.counts() });
  void queryClient.invalidateQueries({ queryKey: tasksKeys.breakdown() });
}

/** Writes `task` in place of its row in every walk, its single read and every column read. */
function drawTask(queryClient: QueryClient, task: TaskEntity) {
  const drawn = knownTask(queryClient, task.id);
  placeInReads(queryClient, task.id, task);
  placeInColumns(queryClient, task.id, task, drawn);
}

/** A task joined or left a milestone, or one on a milestone turned Done or back. */
function movesMilestoneProgress(was: TaskEntity | undefined, now: TaskEntity | null): boolean {
  const before = was?.milestoneId ?? null;
  const after = now?.milestoneId ?? null;
  if (before !== after) return true;
  return before !== null && (was?.isDone ?? false) !== (now?.isDone ?? false);
}

export const useCreateTask = mutation<TaskEntity, TaskInput>({
  run: (app, input) => app.tasks.create(input),
  update: (queryClient, task) => settleTask(queryClient, task.id, task),
});

export interface UpdateTaskVariables {
  id: string;
  input: Partial<TaskInput>;
}

export const useUpdateTask = mutation<TaskEntity, UpdateTaskVariables>({
  run: (app, { id, input }) => app.tasks.update(id, input),
  update: (queryClient, task) => settleTask(queryClient, task.id, task),
});

export type MoveTaskVariables = TaskMove & { id: string };

/**
 * A drag or a tick. The card moves on the drop: the board is written at once with
 * a provisional key just after the task it landed below (or before every key, at
 * the top), and the server's key replaces it. A refusal puts that card back and
 * reads the board again, since other writes may have settled while it was out.
 */
export function useMoveTask(
  options?: UseMutationOptions<
    TaskEntity,
    Error,
    MoveTaskVariables,
    { previous?: TaskEntity; provisional?: TaskEntity }
  >,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    ...withCacheOnSuccess(options, (task, _move, context) =>
      settleTask(queryClient, task.id, task, context?.previous),
    ),
    mutationFn: ({ id, ...move }: MoveTaskVariables) => app.tasks.move(id, move),
    onMutate: async (move) => {
      // Written before anything is awaited: the board lets go of its drag order in the
      // drop's own handler, and a read that lands later shows the card back home for a
      // frame. Cancelling first reverts a read on its way now, so it cannot undo this.
      const cancelled = queryClient.cancelQueries({ queryKey: tasksKeys.lists() });
      const previous = knownTask(queryClient, move.id);
      const provisional = previous
        ? provisionallyMoved(previous, move, knownTasks(queryClient))
        : undefined;
      if (provisional) drawTask(queryClient, provisional);
      await cancelled;
      return { previous, provisional };
    },
    onError: (error, move, context, mutation) => {
      const previous = context?.previous;
      if (previous) drawTask(queryClient, previous);
      void queryClient.invalidateQueries({ queryKey: tasksKeys.lists() });
      return options?.onError?.(error, move, context, mutation);
    },
  });
}

/** A run of moves, each card under the one before it; see `useMoveTasks`. */
interface TaskRun {
  moves: readonly MoveTaskVariables[];
  /** Each card as it was before the run, for what it put back and what it settled. */
  before: ReadonlyMap<string, TaskEntity>;
  /** The cards whose move has not been answered yet. */
  unsettled: Set<string>;
  /** The tab's account at the drop: the run is that account's, and ends if the tab switches. */
  account: string | null;
}

/**
 * Several cards moved as one: a drop of picked cards, or Move to. Every card
 * lands on the board in the frame `run` is called; the moves go to the API one
 * at a time, since each is placed under the one moved before it, and each
 * answer settles its card and draws the cards still waiting under it, so the
 * run keeps its order while the server's keys replace the provisional ones. A
 * refusal stops the run: every card it had not settled goes back where it was,
 * and the board is read again.
 */
export function useMoveTasks() {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  const mutation = useMutation<void, Error, TaskRun>({
    mutationFn: (run) => sendRun(app, queryClient, run),
    onError: (_error, { before, unsettled }) => {
      for (const id of unsettled) {
        const row = before.get(id);
        if (row) drawTask(queryClient, row);
      }
      void queryClient.invalidateQueries({ queryKey: tasksKeys.lists() });
    },
  });
  return {
    run: (moves: readonly MoveTaskVariables[], onSettled?: () => void) => {
      const rows = knownTasks(queryClient);
      const ids = new Set(moves.map((move) => move.id));
      // Written before anything is awaited, as a single move's is: the drop lets go of its order in this handler.
      void queryClient.cancelQueries({ queryKey: tasksKeys.lists() });
      placeProvisionally(queryClient, moves);
      mutation.mutate(
        {
          moves,
          before: new Map(rows.filter((row) => ids.has(row.id)).map((row) => [row.id, row])),
          unsettled: ids,
          account: tabAccountId(),
        },
        { onSettled },
      );
    },
    isPending: mutation.isPending,
    error: mutation.error,
    reset: mutation.reset,
  };
}

/**
 * Sends a run's moves in order, each card settled with its row from before the
 * run, and the cards still waiting placed under it after every answer.
 */
async function sendRun(
  app: ReturnType<typeof useConsumerApp>,
  queryClient: QueryClient,
  { moves, before, unsettled, account }: TaskRun,
) {
  let waiting = moves;
  // A run belongs to the account it was dropped as: once the tab switches, no
  // further move is sent (it would be asked as the next account) and no answer
  // is written into the next account's board.
  const switched = () => tabAccountId() !== account;
  // A board read, a walk or a column, can land between two answers (a
  // task.changed from this run's own moves): it has the waiting cards where they
  // were, so they go back under the run.
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (
      event.type === 'updated' &&
      event.action.type === 'success' &&
      !event.action.manual &&
      matchQuery({ queryKey: tasksKeys.lists() }, event.query) &&
      !switched()
    ) {
      placeProvisionally(queryClient, waiting);
    }
  });
  try {
    for (const [index, move] of moves.entries()) {
      if (switched()) return;
      const { id, ...place } = move;
      const task = await app.tasks.move(id, place);
      if (switched()) return;
      unsettled.delete(move.id);
      waiting = moves.slice(index + 1);
      await settleTask(queryClient, task.id, task, before.get(move.id), false);
      placeProvisionally(queryClient, waiting);
    }
  } finally {
    unsubscribe();
    if (!switched()) refetchBoard(queryClient);
  }
}

/**
 * Writes `moves` onto the board, in order, each with the provisional key a
 * single move gets: in every walk and every column read.
 */
function placeProvisionally(queryClient: QueryClient, moves: readonly MoveTaskVariables[]) {
  for (const move of moves) {
    const rows = knownTasks(queryClient);
    const row = rows.find((candidate) => candidate.id === move.id);
    if (row) drawTask(queryClient, provisionallyMoved(row, move, rows));
  }
}

function rankAfter(move: TaskMove, rows: readonly TaskEntity[]): string {
  const above = move.afterTaskId ? rows.find((row) => row.id === move.afterTaskId) : undefined;
  return above ? `${above.rank}\u0000` : '';
}

/**
 * A key after every card of `status` the board has read but `id`: the card
 * sits at the foot of the pages loaded until the server's key, past cards not
 * read yet, replaces it.
 */
function lastRankAfter(id: string, status: TaskStatus, rows: readonly TaskEntity[]): string {
  let last = '';
  for (const row of rows) {
    if (row.id !== id && row.status === status && row.rank > last) last = row.rank;
  }
  return `${last}\u0000`;
}

function provisionallyMoved(
  task: TaskEntity,
  move: TaskMove,
  rows: readonly TaskEntity[],
): TaskEntity {
  // `''` sorts before every key; a key plus the lowest code point sorts directly after it.
  const rank =
    move.position === 'end' ? lastRankAfter(task.id, move.status, rows) : rankAfter(move, rows);
  return new TaskEntity(
    task.id,
    task.projectId,
    task.milestoneId,
    move.status,
    rank,
    task.title,
    task.notes,
    task.dueDate,
    task.dueTime,
    move.status === 'done' ? (task.completedAt ?? new Date()) : null,
    task.sessions,
    task.createdAt,
    new Date(),
    move.status === 'done' ? null : task.blockedReason,
    task.version,
    task.focusDate,
    task.origin,
    task.triagedAt,
    task.priority,
    task.offTodo,
  );
}

export const useDeleteTask = mutation<void, string>({
  run: (app, id) => app.tasks.remove(id),
  update: (queryClient, _data, id) => settleTask(queryClient, id, null),
});

/**
 * A start's folder that is the host's home: only the host can say its path,
 * so the start asks it before posting. A marker, never a path, so it cannot
 * reach the API as one.
 */
export const HOST_HOME = Symbol('host home');

type HostSession = Extract<StartTaskSessionInput, { session: unknown }>['session'];

/** New session's folder session, in the host's home before the host has named it. */
export type HostHomeSessionInput = Omit<Extract<HostSession, { folder: string }>, 'folder'> & {
  folder: typeof HOST_HOME;
};

type HostHomeStart = Omit<StartTaskSessionInput, 'session' | 'cloud'> & {
  session: HostHomeSessionInput;
  cloud?: never;
};

export type StartTaskSessionVariables = { id: string } & (StartTaskSessionInput | HostHomeStart);

function inHostHome(input: StartTaskSessionInput | HostHomeStart): input is HostHomeStart {
  return input.session?.folder === HOST_HOME;
}

/**
 * The home each start resolved, by its idempotency key: a retry of the same
 * start reaches the API's replay even when the host has gone away since.
 */
const resolvedHomes = new Map<string, string>();

/**
 * Start a session for a task; the session list learns of it on its next read.
 * A folder of `HOST_HOME` is the host's home, asked of the host first.
 */
export const useStartTaskSession = mutation<StartedTaskSession, StartTaskSessionVariables>({
  run: async (app, { id, ...input }) => {
    if (!inHostHome(input)) return app.tasks.startSession(id, input);
    const { session, idempotencyKey } = input;
    const home =
      resolvedHomes.get(idempotencyKey) ?? (await app.hosts.findFolders(session.hostId)).home;
    resolvedHomes.set(idempotencyKey, home);
    return app.tasks.startSession(id, { ...input, session: { ...session, folder: home } });
  },
  update: (queryClient, started) => {
    void queryClient.invalidateQueries({ queryKey: sessionsKeys.lists() });
    return settleTask(queryClient, started.task.id, started.task);
  },
});

export interface LinkTaskSessionVariables {
  id: string;
  sessionId: string;
  seenStatus: TaskEntity['status'];
}

export const useLinkTaskSession = mutation<TaskEntity, LinkTaskSessionVariables>({
  run: (app, { id, sessionId, seenStatus }) => app.tasks.linkSession(id, sessionId, seenStatus),
  update: (queryClient, task) => settleTask(queryClient, task.id, task),
});

/** Dismiss a task an agent made from the Inbox: its person takes it up as it is. */
export const useTriageTask = mutation<TaskEntity, string>({
  run: (app, id) => app.tasks.triage(id),
  update: (queryClient, task) => settleTask(queryClient, task.id, task),
});

export const useUnlinkTaskSession = mutation<TaskEntity, { id: string; sessionId: string }>({
  run: (app, { id, sessionId }) => app.tasks.unlinkSession(id, sessionId),
  update: (queryClient, task) => settleTask(queryClient, task.id, task),
});

export const useCreateMilestone = mutation<MilestoneEntity, MilestoneInput>({
  run: (app, input) => app.tasks.createMilestone(input),
  update: (queryClient) => {
    void queryClient.invalidateQueries({ queryKey: tasksKeys.milestones() });
  },
});

export interface UpdateMilestoneVariables {
  id: string;
  input: Partial<MilestoneInput>;
}

/** A milestone moved to another project takes its tasks with it, so the board refetches too. */
export const useUpdateMilestone = mutation<MilestoneEntity, UpdateMilestoneVariables>({
  run: (app, { id, input }) => app.tasks.updateMilestone(id, input),
  update: (queryClient) => {
    void queryClient.invalidateQueries({ queryKey: tasksKeys.all });
  },
});

/** Its tasks lose their milestone, so the board refetches too. */
export const useDeleteMilestone = mutation<void, string>({
  run: (app, id) => app.tasks.removeMilestone(id),
  update: (queryClient) => {
    void queryClient.invalidateQueries({ queryKey: tasksKeys.all });
  },
});
