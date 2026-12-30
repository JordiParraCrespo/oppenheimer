import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { HostsRepository } from '../../modules/hosts/hosts.repository';
import { HOST_HOME, type StartTaskSessionVariables } from '../../modules/tasks/start-task-session';
import { TaskEntity } from '../../modules/tasks/task.entity';
import type { TaskWalk } from '../../modules/tasks/task-list';
import type { TasksRepository } from '../../modules/tasks/tasks.repository';
import { taskEntity } from '../../testing';
import { useMilestones } from '../milestones.queries';
import { tasksKeys } from '../tasks.keys';
import {
  useBoardColumn,
  useCreateTask,
  useDeleteTask,
  useMoveTask,
  useMoveTasks,
  useStartTaskSession,
  useTask,
  useTaskWalk,
  useUpdateTask,
} from '../tasks.queries';
import { fakeKernel } from './fake-kernel';

/** A walk of the milestones that read none, to the end. */
const NO_MILESTONES = { items: [], stoppedShort: null };

const at = new Date('2026-10-01T00:00:00Z');

function task(
  id: string,
  {
    status = 'todo',
    rank = id,
    milestoneId = null,
    title = id,
    sessionIds = [],
  }: {
    status?: TaskEntity['status'];
    rank?: string;
    milestoneId?: string | null;
    title?: string;
    sessionIds?: string[];
  } = {},
): TaskEntity {
  return taskEntity({
    id,
    projectId: 'p-1',
    milestoneId,
    status,
    rank,
    title,
    completedAt: status === 'done' ? at : null,
    sessions: sessionIds.map((sessionId) => ({
      sessionId,
      origin: 'linked' as const,
      linkedAt: at,
    })),
    createdAt: at,
    updatedAt: at,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** The repository methods these hooks call, so a renamed one fails to compile here. */
type TasksFake = Partial<
  Pick<
    TasksRepository,
    | 'findEveryMilestone'
    | 'findEvery'
    | 'findOne'
    | 'findColumn'
    | 'create'
    | 'update'
    | 'move'
    | 'remove'
    | 'startSession'
  >
> & {
  /** What a walk of the board answers: its tasks, every one read. */
  findAll?: () => Promise<TaskEntity[]>;
};

/** A walk of the board's tasks, as To do or the calendar holds one: the read these writes keep in step. */
const BOARD = { statuses: ['todo', 'doing', 'review', 'done'] } as const;
const useBoard = () => useTaskWalk(BOARD, { select: (walk) => walk.tasks });

function setup(
  { findAll, ...service }: TasksFake,
  hosts: Partial<Pick<HostsRepository, 'findFolders'>> = {},
) {
  const findEvery: TasksRepository['findEvery'] =
    service.findEvery ?? (async () => ({ tasks: (await findAll?.()) ?? [], stoppedShort: null }));
  const app = fakeKernel({
    [TOKENS.TasksRepository]: { ...service, findEvery },
    [TOKENS.HostsRepository]: hosts,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>{children}</OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, queryClient };
}

const columnOf = (rows: TaskEntity[] | undefined, id: string) =>
  rows?.find((row) => row.id === id)?.status;

describe('useMoveTask', () => {
  it('has the card in its new column in the same frame as the drop, even over a board read on its way', async () => {
    const stale = deferred<TaskEntity[]>();
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([task('a'), task('b')])
      .mockReturnValueOnce(stale.promise);
    const { wrapper, queryClient } = setup({
      findAll,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      move: vi.fn(() => new Promise<TaskEntity>(() => {})),
    });
    const { result } = renderHook(() => ({ tasks: useBoard(), move: useMoveTask() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    act(() => void queryClient.refetchQueries({ queryKey: tasksKeys.lists() }));
    await waitFor(() => expect(findAll).toHaveBeenCalledTimes(2));
    const board = () => queryClient.getQueryData<TaskWalk>(tasksKeys.walk(BOARD))?.tasks;

    // The board drops its live order in the same handler; a read that lags the drop puts the card back for a frame.
    let atDrop: string | undefined;
    act(() => {
      result.current.move.mutate({ id: 'a', status: 'doing', afterTaskId: null });
      atDrop = columnOf(board(), 'a');
    });
    await act(async () => stale.resolve([task('a'), task('b')]));

    expect(atDrop).toBe('doing');
    expect(columnOf(board(), 'a')).toBe('doing');
  });

  it('keeps a second drag where it was dropped while the first one settles', async () => {
    const board = [task('a'), task('b')];
    const findAll = vi.fn().mockResolvedValue(board);
    const answers = { a: deferred<TaskEntity>(), b: deferred<TaskEntity>() };
    const move = vi.fn((id: string) => answers[id as keyof typeof answers].promise);
    const { wrapper } = setup({
      findAll,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      move,
    });
    const { result } = renderHook(() => ({ tasks: useBoard(), move: useMoveTask() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    act(() => result.current.move.mutate({ id: 'a', status: 'doing', afterTaskId: null }));
    act(() => result.current.move.mutate({ id: 'b', status: 'doing', afterTaskId: 'a' }));
    await waitFor(() => expect(columnOf(result.current.tasks.data, 'b')).toBe('doing'));

    await act(async () => answers.a.resolve(task('a', { status: 'doing', rank: 'm' })));

    await waitFor(() =>
      expect(result.current.tasks.data?.find((row) => row.id === 'a')?.rank).toBe('m'),
    );
    expect(columnOf(result.current.tasks.data, 'b')).toBe('doing');
    expect(findAll).toHaveBeenCalledTimes(1);
  });

  it('puts back only its own card when refused, keeping a write that settled meanwhile', async () => {
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([task('a'), task('b')])
      .mockReturnValue(new Promise(() => {}));
    const refusal = deferred<TaskEntity>();
    const { wrapper } = setup({
      findAll,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      move: vi.fn(() => refusal.promise),
      update: vi.fn().mockResolvedValue(task('b', { title: 'Renamed' })),
    });
    const { result } = renderHook(
      () => ({ tasks: useBoard(), move: useMoveTask(), update: useUpdateTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    act(() => result.current.move.mutate({ id: 'a', status: 'doing', afterTaskId: null }));
    await act(() => result.current.update.mutateAsync({ id: 'b', input: { title: 'Renamed' } }));
    await act(async () => refusal.reject(new Error('refused')));

    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(columnOf(result.current.tasks.data, 'a')).toBe('todo');
    expect(result.current.tasks.data?.find((row) => row.id === 'b')?.title).toBe('Renamed');
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it('keeps its answer over a board read that was already on its way', async () => {
    const stale = deferred<TaskEntity[]>();
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([task('a')])
      .mockReturnValueOnce(stale.promise);
    const { wrapper, queryClient } = setup({
      findAll,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      update: vi.fn().mockResolvedValue(task('a', { title: 'Renamed' })),
    });
    const { result } = renderHook(() => ({ tasks: useBoard(), update: useUpdateTask() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    act(() => void queryClient.refetchQueries({ queryKey: tasksKeys.lists() }));
    await waitFor(() => expect(findAll).toHaveBeenCalledTimes(2));

    await act(() => result.current.update.mutateAsync({ id: 'a', input: { title: 'Renamed' } }));
    await act(async () => stale.resolve([task('a')]));

    await waitFor(() => expect(result.current.tasks.data?.[0]?.title).toBe('Renamed'));
  });

  // A new status is a second request: the title may be saved when the move is refused.
  it('reads the tasks again when a save fails', async () => {
    const findAll = vi
      .fn()
      .mockResolvedValueOnce([task('a')])
      .mockResolvedValue([task('a', { title: 'Renamed' })]);
    const { wrapper } = setup({
      findAll,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      update: vi.fn().mockRejectedValue(new Error('refused')),
    });
    const { result } = renderHook(() => ({ tasks: useBoard(), update: useUpdateTask() }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    act(() =>
      result.current.update.mutate({ id: 'a', input: { title: 'Renamed', status: 'done' } }),
    );

    await waitFor(() => expect(result.current.update.isError).toBe(true));
    await waitFor(() => expect(result.current.tasks.data?.[0]?.title).toBe('Renamed'));
  });

  it("reads the milestones again when a milestone's task turns Done", async () => {
    const findMilestones = vi.fn().mockResolvedValue(NO_MILESTONES);
    const { wrapper } = setup({
      findAll: vi.fn().mockResolvedValue([task('a', { milestoneId: 'g-1' })]),
      findEveryMilestone: findMilestones,
      move: vi.fn().mockResolvedValue(task('a', { milestoneId: 'g-1', status: 'done' })),
    });
    const { result } = renderHook(
      () => ({ tasks: useBoard(), milestones: useMilestones(), move: useMoveTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.milestones.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    await act(() =>
      result.current.move.mutateAsync({ id: 'a', status: 'done', afterTaskId: null }),
    );

    await waitFor(() => expect(findMilestones).toHaveBeenCalledTimes(2));
  });
});

describe('useMoveTasks', () => {
  const picked = [
    { id: 'b', status: 'doing' as const, afterTaskId: 'x' },
    { id: 'a', status: 'doing' as const, afterTaskId: 'b' },
    { id: 'c', status: 'doing' as const, afterTaskId: 'a' },
  ];
  const doingOf = (rows: TaskEntity[] | undefined) =>
    (rows ?? [])
      .filter((row) => row.status === 'doing')
      .sort((left, right) => (left.rank < right.rank ? -1 : left.rank > right.rank ? 1 : 0))
      .map((row) => row.id);

  function board(service: TasksFake) {
    const { wrapper, queryClient } = setup({
      findAll: vi
        .fn()
        .mockResolvedValueOnce([
          task('a'),
          task('b'),
          task('c'),
          task('x', { status: 'doing' }),
          task('y', { status: 'doing' }),
        ])
        .mockReturnValue(new Promise(() => {})),
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      ...service,
    });
    const rendered = renderHook(() => ({ tasks: useBoard(), moveAll: useMoveTasks() }), {
      wrapper,
    });
    const rows = () => queryClient.getQueryData<TaskWalk>(tasksKeys.walk(BOARD))?.tasks;
    return { ...rendered, rows, queryClient };
  }

  it('lands every picked card on the drop and keeps their order while each answer comes back', async () => {
    const answers = {
      a: deferred<TaskEntity>(),
      b: deferred<TaskEntity>(),
      c: deferred<TaskEntity>(),
    };
    const move = vi.fn((id: string) => answers[id as keyof typeof answers].promise);
    const { result, rows } = board({ move });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    act(() => result.current.moveAll.run(picked));
    expect(doingOf(rows())).toEqual(['x', 'b', 'a', 'c', 'y']);

    // The server's key for b sorts after x and before y, above the provisional keys under x.
    await act(async () => answers.b.resolve(task('b', { status: 'doing', rank: 'xm' })));
    await waitFor(() => expect(move).toHaveBeenCalledTimes(2));
    expect(doingOf(rows())).toEqual(['x', 'b', 'a', 'c', 'y']);

    await act(async () => answers.a.resolve(task('a', { status: 'doing', rank: 'xn' })));
    await waitFor(() => expect(move).toHaveBeenCalledTimes(3));
    expect(doingOf(rows())).toEqual(['x', 'b', 'a', 'c', 'y']);
  });

  // Regression: a run went on after the tab switched account, sending its
  // remaining moves as the next account and writing the previous account's
  // answers into the board on screen.
  it('stops a run when the tab switches account: no move sent as the next one, no answer drawn', async () => {
    activeAccountStore.setState({ accountId: 'account-a' });
    const answers = {
      a: deferred<TaskEntity>(),
      b: deferred<TaskEntity>(),
      c: deferred<TaskEntity>(),
    };
    const move = vi.fn((id: string) => answers[id as keyof typeof answers].promise);
    const { result, rows } = board({ move });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    act(() => result.current.moveAll.run(picked));
    await waitFor(() => expect(move).toHaveBeenCalledTimes(1));
    const drawn = doingOf(rows());

    activeAccountStore.setState({ accountId: 'account-b' });
    await act(async () => answers.b.resolve(task('b', { status: 'doing', rank: 'xm' })));
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

    expect(move).toHaveBeenCalledTimes(1);
    expect(doingOf(rows())).toEqual(drawn);
    expect(rows()?.find((row) => row.id === 'b')?.rank).not.toBe('xm');
    activeAccountStore.setState({ accountId: null });
  });

  it('keeps the waiting cards in the run when a board read lands between two answers', async () => {
    const answers = {
      a: deferred<TaskEntity>(),
      b: deferred<TaskEntity>(),
      c: deferred<TaskEntity>(),
    };
    const move = vi.fn((id: string) => answers[id as keyof typeof answers].promise);
    // The server after b's move only: a and c are still in To do there.
    const afterB = [
      task('a'),
      task('b', { status: 'doing', rank: 'xm' }),
      task('c'),
      task('x', { status: 'doing' }),
      task('y', { status: 'doing' }),
    ];
    const { result, rows, queryClient } = board({ move });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    act(() => result.current.moveAll.run(picked));

    await act(async () => answers.b.resolve(afterB[1] as TaskEntity));
    await waitFor(() => expect(move).toHaveBeenCalledTimes(2));
    await act(() =>
      queryClient.fetchQuery({
        queryKey: tasksKeys.walk(BOARD),
        queryFn: async (): Promise<TaskWalk> => ({ tasks: afterB, stoppedShort: null }),
      }),
    );

    expect(doingOf(rows())).toEqual(['x', 'b', 'a', 'c', 'y']);
  });

  it('refreshes milestone progress for cards that turn Done in a run', async () => {
    const findMilestones = vi.fn().mockResolvedValue(NO_MILESTONES);
    const { wrapper } = setup({
      findAll: vi
        .fn()
        .mockResolvedValue([task('a', { milestoneId: 'm' }), task('b', { milestoneId: 'm' })]),
      findEveryMilestone: findMilestones,
      move: vi.fn((id: string) => Promise.resolve(task(id, { status: 'done', milestoneId: 'm' }))),
    });
    const { result } = renderHook(
      () => ({ tasks: useBoard(), milestones: useMilestones(), moveAll: useMoveTasks() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.milestones.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    const reads = findMilestones.mock.calls.length;

    act(() =>
      result.current.moveAll.run([
        { id: 'a', status: 'done', afterTaskId: null },
        { id: 'b', status: 'done', afterTaskId: 'a' },
      ]),
    );

    await waitFor(() => expect(result.current.moveAll.isPending).toBe(false));
    await waitFor(() => expect(findMilestones.mock.calls.length).toBeGreaterThan(reads));
  });

  it('puts back every card it had not moved when a move is refused', async () => {
    const move = vi.fn((id: string) =>
      id === 'b'
        ? Promise.resolve(task('b', { status: 'doing', rank: 'xm' }))
        : Promise.reject(new Error('refused')),
    );
    const { result, rows } = board({ move });
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    act(() => result.current.moveAll.run(picked));

    await waitFor(() => expect(result.current.moveAll.error?.message).toBe('refused'));
    expect(move).toHaveBeenCalledTimes(2);
    expect(doingOf(rows())).toEqual(['x', 'b', 'y']);
    expect(columnOf(rows(), 'a')).toBe('todo');
    expect(columnOf(rows(), 'c')).toBe('todo');
  });
});

describe('the milestones', () => {
  it('are not read again for a write that moves no count', async () => {
    const findMilestones = vi.fn().mockResolvedValue(NO_MILESTONES);
    const renamed = task('a', { milestoneId: 'g-1', title: 'Renamed' });
    const { wrapper } = setup({
      // A new task is read with the walk again: it was not in it.
      findAll: vi
        .fn()
        .mockResolvedValueOnce([task('a', { milestoneId: 'g-1' })])
        .mockResolvedValue([renamed, task('b')]),
      findEveryMilestone: findMilestones,
      update: vi.fn().mockResolvedValue(renamed),
      create: vi.fn().mockResolvedValue(task('b')),
    });
    const { result } = renderHook(
      () => ({
        tasks: useBoard(),
        milestones: useMilestones(),
        update: useUpdateTask(),
        create: useCreateTask(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.milestones.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    await act(() => result.current.update.mutateAsync({ id: 'a', input: { title: 'Renamed' } }));
    await act(() => result.current.create.mutateAsync({ title: 'b' }));

    await waitFor(() =>
      expect(result.current.tasks.data?.map((row) => row.title)).toEqual(['Renamed', 'b']),
    );
    expect(findMilestones).toHaveBeenCalledTimes(1);
  });

  it('are read again when a task joins a milestone', async () => {
    const findMilestones = vi.fn().mockResolvedValue(NO_MILESTONES);
    const { wrapper } = setup({
      findAll: vi.fn().mockResolvedValue([task('a')]),
      findEveryMilestone: findMilestones,
      update: vi.fn().mockResolvedValue(task('a', { milestoneId: 'g-1' })),
    });
    const { result } = renderHook(
      () => ({ tasks: useBoard(), milestones: useMilestones(), update: useUpdateTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.milestones.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));

    await act(() => result.current.update.mutateAsync({ id: 'a', input: { milestoneId: 'g-1' } }));

    await waitFor(() => expect(findMilestones).toHaveBeenCalledTimes(2));
  });
});

describe('milestone progress', () => {
  async function settled(
    board: TaskEntity[],
    service: TasksFake,
    write: (hooks: {
      update: ReturnType<typeof useUpdateTask>;
      remove: ReturnType<typeof useDeleteTask>;
    }) => Promise<unknown>,
  ) {
    const findMilestones = vi.fn().mockResolvedValue(NO_MILESTONES);
    const { wrapper } = setup({
      findAll: vi.fn().mockResolvedValue(board),
      findEveryMilestone: findMilestones,
      ...service,
    });
    const { result } = renderHook(
      () => ({
        tasks: useBoard(),
        milestones: useMilestones(),
        update: useUpdateTask(),
        remove: useDeleteTask(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.milestones.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.tasks.isSuccess).toBe(true));
    await act(() => write(result.current));
    return findMilestones;
  }

  it('is read again when a task leaves its milestone', async () => {
    const findMilestones = await settled(
      [task('a', { milestoneId: 'g-1' })],
      { update: vi.fn().mockResolvedValue(task('a')) },
      ({ update }) => update.mutateAsync({ id: 'a', input: { milestoneId: null } }),
    );

    await waitFor(() => expect(findMilestones).toHaveBeenCalledTimes(2));
  });

  it("is read again when a milestone's task is deleted", async () => {
    const findMilestones = await settled(
      [task('a', { milestoneId: 'g-1' })],
      { remove: vi.fn().mockResolvedValue(undefined) },
      ({ remove }) => remove.mutateAsync('a'),
    );

    await waitFor(() => expect(findMilestones).toHaveBeenCalledTimes(2));
  });

  it('is not read again when a task on no milestone is deleted', async () => {
    const findMilestones = await settled(
      [task('a')],
      { remove: vi.fn().mockResolvedValue(undefined) },
      ({ remove }) => remove.mutateAsync('a'),
    );

    expect(findMilestones).toHaveBeenCalledTimes(1);
  });
});

describe('the task walks', () => {
  const DAY = { todo: { day: '2026-12-19', today: '2026-12-19', timeZone: 'Europe/Madrid' } };

  // Regression: To do read every task, so a task put on a day was on it at
  // once; read by day, a walk that did not hold the task must read again, and
  // one that held it must keep its row written in place, not read back over a
  // card still waiting for its own answer.
  it('writes a task in place in the walk that holds it and reads again the walk that did not', async () => {
    const before = task('a');
    const after = taskEntity({
      id: 'a',
      projectId: 'p-1',
      rank: 'a',
      title: 'Planned',
      createdAt: at,
      updatedAt: at,
      version: 2,
      focusDate: '2026-12-19',
    });
    const findEvery = vi.fn(async (filter: object) => ({
      tasks: 'todo' in filter ? [] : [before],
      stoppedShort: null,
    }));
    const { wrapper, queryClient } = setup({
      findEvery,
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      update: vi.fn().mockResolvedValue(after),
    });
    const { result } = renderHook(
      () => ({ board: useBoard(), day: useTaskWalk(DAY), update: useUpdateTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.day.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.board.isSuccess).toBe(true));
    findEvery.mockClear();

    await act(() =>
      result.current.update.mutateAsync({ id: 'a', input: { focusDate: '2026-12-19' } }),
    );

    expect(queryClient.getQueryData<TaskWalk>(tasksKeys.walk(BOARD))?.tasks).toEqual([after]);
    await waitFor(() => expect(findEvery).toHaveBeenCalledWith(DAY));
    expect(findEvery).not.toHaveBeenCalledWith(BOARD);
  });

  it('takes a deleted task out of every walk and reads its dialog as gone', async () => {
    const { wrapper, queryClient } = setup({
      findAll: async () => [task('a'), task('b')],
      findOne: vi.fn().mockResolvedValue(task('a')),
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      remove: vi.fn().mockResolvedValue(undefined),
    });
    const { result } = renderHook(
      () => ({ board: useBoard(), one: useTask('a'), remove: useDeleteTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.one.data?.id).toBe('a'));
    await waitFor(() => expect(result.current.board.isSuccess).toBe(true));

    await act(() => result.current.remove.mutateAsync('a'));

    expect(
      queryClient.getQueryData<TaskWalk>(tasksKeys.walk(BOARD))?.tasks.map((t) => t.id),
    ).toEqual(['b']);
    await waitFor(() => expect(result.current.one.data).toBeNull());
  });
});

/**
 * The phone's board read every task and drew its columns from them; it now
 * reads each column a page at a time. What breaks it: a first page that
 * failed drawn as an empty column, or a later page that failed taking the
 * cards already read with it.
 */
describe('useBoardColumn', () => {
  it('is failed, not an empty column, when its first page fails', async () => {
    const { wrapper } = setup({ findColumn: vi.fn().mockRejectedValue(new Error('down')) });
    const { result } = renderHook(() => useBoardColumn('todo', {}), { wrapper });

    await waitFor(() => expect(result.current.failed).toBeInstanceOf(Error));
    expect(result.current.column).toBeNull();
    expect(result.current.pending).toBe(false);
  });

  it('keeps the cards read when the next page fails, and says so', async () => {
    const findColumn = vi
      .fn()
      .mockResolvedValueOnce({ tasks: [task('a')], total: 2, nextCursor: 'next' })
      .mockRejectedValueOnce(new Error('down'));
    const { wrapper } = setup({ findColumn });
    const { result } = renderHook(() => useBoardColumn('todo', {}), { wrapper });
    await waitFor(() => expect(result.current.column?.hasMore).toBe(true));

    act(() => result.current.column?.showMore());

    await waitFor(() => expect(result.current.column?.moreError).toBeInstanceOf(Error));
    expect(result.current.column?.tasks.map((row) => row.id)).toEqual(['a']);
    expect(result.current.column?.total).toBe(2);
    expect(result.current.failed).toBeNull();
    expect(findColumn).toHaveBeenLastCalledWith('todo', {}, 'next');
  });
});

describe('useStartTaskSession', () => {
  it('opens a session with no repository in the folder the host names as its home', async () => {
    const findFolders = vi.fn().mockResolvedValue({ home: '/home/ada' });
    const startSession = vi
      .fn()
      .mockResolvedValue({ task: task('t-1', { status: 'doing' }), sessionId: 's-1', hints: [] });
    const { wrapper } = setup({ startSession }, { findFolders });
    const { result } = renderHook(() => useStartTaskSession(), { wrapper });

    await act(() =>
      result.current.mutateAsync({
        id: 't-1',
        session: { hostId: 'h-1', agent: 'shell', folder: HOST_HOME },
        seenStatus: 'todo',
        idempotencyKey: 'k-1',
      }),
    );

    expect(findFolders).toHaveBeenCalledWith('h-1');
    expect(startSession).toHaveBeenCalledWith('t-1', {
      session: { hostId: 'h-1', agent: 'shell', folder: '/home/ada' },
      seenStatus: 'todo',
      idempotencyKey: 'k-1',
    });
  });

  it('retries a start with the home it already resolved, though the host has gone away', async () => {
    const findFolders = vi
      .fn()
      .mockResolvedValueOnce({ home: '/home/ada' })
      .mockRejectedValue(new Error('host offline'));
    const startSession = vi
      .fn()
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValue({ task: task('t-1', { status: 'doing' }), sessionId: 's-1', hints: [] });
    const { wrapper } = setup({ startSession }, { findFolders });
    const { result } = renderHook(() => useStartTaskSession(), { wrapper });
    const start: StartTaskSessionVariables = {
      id: 't-1',
      session: { hostId: 'h-1', agent: 'shell', folder: HOST_HOME },
      seenStatus: 'todo',
      idempotencyKey: 'k-retry',
    };

    await act(() => result.current.mutateAsync(start).catch(() => undefined));
    await act(() => result.current.mutateAsync(start));

    expect(startSession).toHaveBeenLastCalledWith('t-1', {
      session: { hostId: 'h-1', agent: 'shell', folder: '/home/ada' },
      seenStatus: 'todo',
      idempotencyKey: 'k-retry',
    });
  });
});
