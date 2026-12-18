import { tabAccountId } from '@oppenheimer/frontend-core';

('use client');

import {
  useQuery,
  useSuspenseQueries,
  useSuspenseQuery,
  withCacheOnSuccess,
} from '@oppenheimer/frontend-core/react';
import {
  type QueryClient,
  type UseMutationOptions,
  type UseQueryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { PlanStats, PlanStatsQuery } from '../modules/tasks/plan-stats';
import {
  type MilestoneEntity,
  type MilestoneInput,
  TaskEntity,
  type TaskInput,
  type TaskMove,
} from '../modules/tasks/task.entity';
import type { StartedTaskSession, StartTaskSessionInput } from '../modules/tasks/tasks.repository';
import type { WorkAnalytics, WorkAnalyticsQuery } from '../modules/tasks/work-analytics';
import { useConsumerApp } from './context';
import { useHostListQuery, useHostPresencePoll } from './hosts.queries';
import { usePollWhile } from './live-poll';
import { mutation } from './mutation';
import { useProjectListQuery } from './projects.queries';
import { sessionsKeys } from './sessions.keys';
import { useSessionListPoll, useSessionListQuery } from './sessions.queries';
import { tasksKeys } from './tasks.keys';

/**
 * Every task on the board, in board order. One read serves the columns, the
 * sidebar's counts and the rail's: pass `select` for less than the whole list.
 */
export function useTasks<TData = TaskEntity[]>(
  options?: Omit<UseQueryOptions<TaskEntity[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<TaskEntity[], Error, TData>({ ...useTaskListQuery(), ...options });
}

/**
 * Start session's three reads under a Suspense `QueryState`: the tasks, the
 * projects and the hosts with their presence, polled while the dialog is
 * open. They fetch side by side; `error` is the first refetch that failed
 * over data already drawn.
 */
export function useSuspenseStartSession() {
  const [tasks, projects, hosts] = useSuspenseQueries({
    queries: [
      useTaskListQuery(),
      useProjectListQuery(),
      { ...useHostListQuery(), ...useHostPresencePoll(true) },
    ],
  });
  return {
    tasks: tasks.data,
    projects: projects.data,
    hosts: hosts.data,
    error: tasks.error ?? projects.error ?? hosts.error,
  };
}

/** The tasks read, for both hooks over it: the key and the fetch, once. */
export function useTaskListQuery() {
  const app = useConsumerApp();
  return { queryKey: tasksKeys.list(), queryFn: () => app.tasks.findAll() };
}

/** The milestones of the workspace, with their progress. */
export function useMilestones<TData = MilestoneEntity[]>(
  options?: Omit<UseQueryOptions<MilestoneEntity[], Error, TData>, 'queryKey' | 'queryFn'>,
) {
  return useQuery<MilestoneEntity[], Error, TData>({ ...useMilestoneListQuery(), ...options });
}

/**
 * The task dialog's and the milestones timeline's three reads under a
 * Suspense `QueryState`: the tasks, the projects they are filed under and the
 * milestones, fetched side by side. `error` is the first refetch that failed
 * over data already drawn.
 */
export function useSuspensePlan() {
  const [tasks, projects, milestones] = useSuspenseQueries({
    queries: [useTaskListQuery(), useProjectListQuery(), useMilestoneListQuery()],
  });
  return {
    tasks: tasks.data,
    projects: projects.data,
    milestones: milestones.data,
    error: tasks.error ?? projects.error ?? milestones.error,
  };
}

/**
 * The board's reads under a Suspense `QueryState`: the tasks, and what a card
 * names beside its title — its project, its milestone, its session and that
 * session's host — fetched side by side. `error` is the first refetch that
 * failed over data already drawn.
 */
export function useSuspenseTaskBoard() {
  const [tasks, projects, milestones, sessions, hosts] = useSuspenseQueries({
    queries: [
      useTaskListQuery(),
      useProjectListQuery(),
      useMilestoneListQuery(),
      { ...useSessionListQuery(), ...useSessionListPoll() },
      useHostListQuery(),
    ],
  });
  return {
    tasks: tasks.data,
    projects: projects.data,
    milestones: milestones.data,
    sessions: sessions.data,
    hosts: hosts.data,
    error: tasks.error ?? projects.error ?? milestones.error ?? sessions.error ?? hosts.error,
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

/** The milestones read, for every hook over it: the key and the fetch, once. */
function useMilestoneListQuery() {
  const app = useConsumerApp();
  return { queryKey: tasksKeys.milestoneList(), queryFn: () => app.tasks.findMilestones() };
}

/**
 * The server's answer replaces that task's row on the board, or removes it on a
 * delete; milestones refetch when a milestone's `doneCount` or `totalCount` can move.
 * `previous` is the row before the write: read from the board unless the caller
 * already drew a provisional one there. A board read already in flight is
 * cancelled first, so an answer from before the write cannot land on top of it.
 */
async function settleTask(
  queryClient: QueryClient,
  id: string,
  task: TaskEntity | null,
  previous = queryClient.getQueryData<TaskEntity[]>(tasksKeys.list())?.find((row) => row.id === id),
) {
  const boardKnown = queryClient.getQueryData(tasksKeys.list()) !== undefined;
  if (boardKnown) await queryClient.cancelQueries({ queryKey: tasksKeys.list(), exact: true });
  queryClient.setQueryData<TaskEntity[]>(tasksKeys.list(), (rows) => {
    if (!rows) return rows;
    const rest = rows.filter((row) => row.id !== id);
    return task ? [...rest, task] : rest;
  });
  if (!boardKnown || movesMilestoneProgress(previous, task)) {
    void queryClient.invalidateQueries({ queryKey: tasksKeys.milestones() });
  }
  void queryClient.invalidateQueries({ queryKey: tasksKeys.stats() });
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

export interface MoveTaskVariables extends TaskMove {
  id: string;
}

/**
 * A drag or a tick. The card moves on the drop: the board is written at once with
 * a provisional key just after the task it landed below (or before every key, at
 * the top), and the server's key replaces it. A refusal puts that card back and
 * reads the board again, since other writes may have settled while it was out.
 */
export function useMoveTask(
  options?: UseMutationOptions<TaskEntity, Error, MoveTaskVariables, { previous?: TaskEntity }>,
) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useMutation({
    ...withCacheOnSuccess(options, (task, _move, context) =>
      settleTask(queryClient, task.id, task, context?.previous),
    ),
    mutationFn: ({ id, status, afterTaskId }: MoveTaskVariables) =>
      app.tasks.move(id, { status, afterTaskId }),
    onMutate: async (move) => {
      // Written before anything is awaited: the board lets go of its drag order in the
      // drop's own handler, and a read that lands later shows the card back home for a
      // frame. Cancelling first reverts a read on its way now, so it cannot undo this.
      const cancelled = queryClient.cancelQueries({ queryKey: tasksKeys.list() });
      const rows = queryClient.getQueryData<TaskEntity[]>(tasksKeys.list());
      const previous = rows?.find((row) => row.id === move.id);
      queryClient.setQueryData<TaskEntity[]>(tasksKeys.list(), (current) =>
        current?.map((row) => (row.id === move.id ? provisionallyMoved(row, move, current) : row)),
      );
      await cancelled;
      return { previous };
    },
    onError: (error, move, context, mutation) => {
      const previous = context?.previous;
      if (previous) {
        queryClient.setQueryData<TaskEntity[]>(tasksKeys.list(), (rows) =>
          rows?.map((row) => (row.id === previous.id ? previous : row)),
        );
      }
      void queryClient.invalidateQueries({ queryKey: tasksKeys.list() });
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
      queryClient.setQueryData<TaskEntity[]>(tasksKeys.list(), (rows) =>
        rows?.map((row) => (unsettled.has(row.id) ? (before.get(row.id) ?? row) : row)),
      );
      void queryClient.invalidateQueries({ queryKey: tasksKeys.list() });
    },
  });
  return {
    run: (moves: readonly MoveTaskVariables[], onSettled?: () => void) => {
      const rows = queryClient.getQueryData<TaskEntity[]>(tasksKeys.list()) ?? [];
      const ids = new Set(moves.map((move) => move.id));
      // Written before anything is awaited, as a single move's is: the drop lets go of its order in this handler.
      void queryClient.cancelQueries({ queryKey: tasksKeys.list() });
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
  // A board read can land between two answers (a task.changed from this run's own
  // moves): it has the waiting cards where they were, so they go back under the run.
  // Hashed as the client hashes it, which names the tab's account.
  const board = queryClient.defaultQueryOptions({ queryKey: tasksKeys.list() }).queryHash;
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (
      event.type === 'updated' &&
      event.action.type === 'success' &&
      !event.action.manual &&
      event.query.queryHash === board &&
      !switched()
    ) {
      placeProvisionally(queryClient, waiting);
    }
  });
  try {
    for (const [index, move] of moves.entries()) {
      if (switched()) return;
      const task = await app.tasks.move(move.id, {
        status: move.status,
        afterTaskId: move.afterTaskId,
      });
      if (switched()) return;
      unsettled.delete(move.id);
      waiting = moves.slice(index + 1);
      await settleTask(queryClient, task.id, task, before.get(move.id));
      placeProvisionally(queryClient, waiting);
    }
  } finally {
    unsubscribe();
  }
}

/** Writes `moves` onto the board, in order, each with the provisional key a single move gets. */
function placeProvisionally(queryClient: QueryClient, moves: readonly MoveTaskVariables[]) {
  queryClient.setQueryData<TaskEntity[]>(tasksKeys.list(), (current) =>
    current
      ? moves.reduce(
          (rows, move) =>
            rows.map((row) => (row.id === move.id ? provisionallyMoved(row, move, rows) : row)),
          current,
        )
      : current,
  );
}

function provisionallyMoved(task: TaskEntity, move: TaskMove, rows: TaskEntity[]): TaskEntity {
  const above = move.afterTaskId ? rows.find((row) => row.id === move.afterTaskId) : undefined;
  // `''` sorts before every key; a key plus the lowest code point sorts directly after it.
  const rank = above ? `${above.rank}\u0000` : '';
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
