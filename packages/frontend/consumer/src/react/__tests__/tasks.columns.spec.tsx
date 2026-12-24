import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import type { TaskStatus } from '@oppenheimer/shared/schemas/task';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import type { BoardFilter, TaskColumnPage } from '../../modules/tasks/board';
import { TaskEntity } from '../../modules/tasks/task.entity';
import type { TaskWalk } from '../../modules/tasks/task-list';
import type { TasksRepository } from '../../modules/tasks/tasks.repository';
import { taskEntity } from '../../testing';
import { placeInColumns } from '../tasks.columns';
import { tasksKeys } from '../tasks.keys';
import {
  useCreateTask,
  useMoveTask,
  useMoveTasks,
  useSuspenseBoardColumns,
  useTaskCounts,
  useUpdateTask,
} from '../tasks.queries';
import { fakeKernel } from './fake-kernel';

/** A walk of the milestones that read none, to the end. */
const NO_MILESTONES = { items: [], stoppedShort: null };

/**
 * The board read a column at a time. What matters: each column asks for its
 * own first page by status and narrowed as the board is, its head is the API's
 * count and not the cards read, Load more reads the page after the cursor under
 * the cards already there, a page that fails keeps them and says so, and a card
 * moved between columns leaves one column's pages and enters the other's with
 * both counts moving, all of it put back when the move is refused. Move to
 * asks for the end of a column it has read only part of, and the header's
 * counts are the API's, read again when a write settles.
 */

const at = new Date('2026-10-01T00:00:00Z');

function task(id: string, status: TaskStatus = 'todo', rank = id): TaskEntity {
  return taskEntity({
    id,
    projectId: 'p-1',
    status,
    rank,
    title: id,
    completedAt: status === 'done' ? at : null,
    createdAt: at,
    updatedAt: at,
  });
}

function page(tasks: TaskEntity[], total: number, nextCursor: string | null = null) {
  return { tasks, total, nextCursor } satisfies TaskColumnPage;
}

/** A walk of the tasks the client holds beside the columns, as To do's or the calendar's. */
function holdWalk(queryClient: QueryClient, tasks: TaskEntity[]) {
  queryClient.setQueryData<TaskWalk>(tasksKeys.walk({ dueFrom: '2026-01-01' }), {
    tasks,
    stoppedShort: null,
  });
}

type ColumnFake = (
  status: TaskStatus,
  filter: BoardFilter,
  cursor?: string,
) => Promise<TaskColumnPage>;

function setup(
  findColumn: ColumnFake,
  tasks: Partial<
    Pick<TasksRepository, 'findEveryMilestone' | 'move' | 'findCounts' | 'create' | 'update'>
  > = {},
) {
  const app = fakeKernel({
    [TOKENS.TasksRepository]: {
      findColumn: vi.fn(findColumn),
      findEveryMilestone: vi.fn().mockResolvedValue(NO_MILESTONES),
      ...tasks,
    },
    [TOKENS.ProjectsRepository]: {
      findEvery: vi.fn().mockResolvedValue({ items: [], stoppedShort: null }),
    },
    [TOKENS.SessionsService]: { findAll: vi.fn().mockResolvedValue([]) },
    [TOKENS.HostsRepository]: { findAll: vi.fn().mockResolvedValue([]) },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense>{children}</Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, queryClient };
}

const ids = (rows: readonly TaskEntity[]) => rows.map((row) => row.id);

describe('useSuspenseBoardColumns', () => {
  it('asks each column for its own first page, narrowed as the board is, and heads it with the API’s count', async () => {
    const findColumn = vi.fn<ColumnFake>(async (status) =>
      status === 'todo' ? page([task('a'), task('b')], 120, 'after-b') : page([], 0),
    );
    const { wrapper } = setup(findColumn);
    const filter = { projectIds: ['p-1'] };
    const { result } = renderHook(() => useSuspenseBoardColumns(filter), { wrapper });

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(findColumn.mock.calls.map(([status, asked, cursor]) => [status, asked, cursor])).toEqual(
      (['todo', 'doing', 'review', 'done'] as const).map((status) => [status, filter, undefined]),
    );
    expect(ids(result.current.columns.todo.tasks)).toEqual(['a', 'b']);
    expect(result.current.columns.todo.total).toBe(120);
    expect(result.current.columns.todo.hasMore).toBe(true);
    expect(result.current.columns.done.hasMore).toBe(false);
  });

  it('reads the page after the cursor under the cards already there, and keeps them when it fails', async () => {
    let failNext = true;
    const findColumn = vi.fn<ColumnFake>(async (status, _filter, cursor) => {
      if (status !== 'todo') return page([], 0);
      if (!cursor) return page([task('a'), task('b')], 3, 'after-b');
      if (failNext) throw new Error('down');
      return page([task('c')], 3);
    });
    const { wrapper } = setup(findColumn);
    const { result } = renderHook(() => useSuspenseBoardColumns({}), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() => result.current.columns.todo.showMore());
    await waitFor(() => expect(result.current.columns.todo.moreError).not.toBeNull());
    expect(ids(result.current.columns.todo.tasks)).toEqual(['a', 'b']);
    expect(result.current.error).toBeNull();

    failNext = false;
    act(() => result.current.columns.todo.showMore());
    await waitFor(() => expect(ids(result.current.columns.todo.tasks)).toEqual(['a', 'b', 'c']));
    expect(findColumn).toHaveBeenLastCalledWith('todo', {}, 'after-b');
    expect(result.current.columns.todo.moreError).toBeNull();
    expect(result.current.columns.todo.hasMore).toBe(false);
  });
});

describe('a move between paged columns', () => {
  function board(findColumn: ColumnFake, move: TasksRepository['move']) {
    const { wrapper, queryClient } = setup(findColumn, { move: vi.fn(move) });
    const rendered = renderHook(
      () => ({ board: useSuspenseBoardColumns({}), move: useMoveTask() }),
      { wrapper },
    );
    return { ...rendered, queryClient };
  }

  const firstPages: ColumnFake = async (status) => {
    if (status === 'todo') return page([task('a'), task('b')], 40, 'after-b');
    if (status === 'done') return page([task('z', 'done', 'k')], 300, 'after-z');
    return page([], 0);
  };

  it('leaves one column’s pages and enters the other’s at the top, both counts moving, and the server’s answer settles it', async () => {
    let answer!: (task: TaskEntity) => void;
    let moved = false;
    // The server's columns: what the read after the move answers once the move landed.
    const server: ColumnFake = async (status, filter, cursor) => {
      if (!moved) return firstPages(status, filter, cursor);
      if (status === 'todo') return page([task('b')], 39, 'after-b');
      if (status === 'done')
        return page([task('a', 'done', 'b'), task('z', 'done', 'k')], 301, 'after-z');
      return page([], 0);
    };
    const { result, queryClient } = board(
      server,
      () =>
        new Promise<TaskEntity>((resolve) => {
          answer = resolve;
        }),
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() => result.current.move.mutate({ id: 'a', status: 'done', afterTaskId: null }));

    await waitFor(() => expect(ids(result.current.board.columns.todo.tasks)).toEqual(['b']));
    expect(result.current.board.columns.todo.total).toBe(39);
    expect(ids(result.current.board.columns.done.tasks)).toEqual(['a', 'z']);
    expect(result.current.board.columns.done.total).toBe(301);

    const refetch = vi.spyOn(queryClient, 'invalidateQueries');
    moved = true;
    await act(async () => answer(task('a', 'done', 'b')));

    await waitFor(() => expect(result.current.move.isSuccess).toBe(true));
    expect(ids(result.current.board.columns.done.tasks)).toEqual(['a', 'z']);
    expect(result.current.board.columns.done.total).toBe(301);
    expect(result.current.board.columns.todo.total).toBe(39);
    // Read again once settled, for the counts and the order as the server keeps them.
    expect(refetch).toHaveBeenCalledWith({ queryKey: tasksKeys.columns() });
    expect(refetch).toHaveBeenCalledWith({ queryKey: tasksKeys.counts() });
  });

  it('puts the card and both counts back when the move is refused', async () => {
    let refuse!: (error: Error) => void;
    const { result } = board(
      firstPages,
      () =>
        new Promise<TaskEntity>((_resolve, reject) => {
          refuse = reject;
        }),
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() => result.current.move.mutate({ id: 'a', status: 'done', afterTaskId: null }));
    await waitFor(() => expect(result.current.board.columns.done.total).toBe(301));
    await act(async () => refuse(new Error('refused')));

    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b']);
    expect(result.current.board.columns.todo.total).toBe(40);
    expect(ids(result.current.board.columns.done.tasks)).toEqual(['z']);
    expect(result.current.board.columns.done.total).toBe(300);
  });

  it('lands a card dropped under another in the column it was dropped in, after that card', async () => {
    const { result } = board(firstPages, () => new Promise<TaskEntity>(() => {}));
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() => result.current.move.mutate({ id: 'b', status: 'done', afterTaskId: 'z' }));

    await waitFor(() => expect(ids(result.current.board.columns.done.tasks)).toEqual(['z', 'b']));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a']);
  });

  it('puts Move to’s cards after the last card loaded, asking the server for the end of the column', async () => {
    const move = vi.fn(() => new Promise<TaskEntity>(() => {}));
    const { wrapper } = setup(firstPages, { move });
    const { result } = renderHook(
      () => ({ board: useSuspenseBoardColumns({}), moves: useMoveTasks() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() =>
      result.current.moves.run([
        { id: 'a', status: 'done', position: 'end' },
        { id: 'b', status: 'done', position: 'end' },
      ]),
    );

    // Done has 300 cards and the board read one page: the two go under it, in order.
    await waitFor(() =>
      expect(ids(result.current.board.columns.done.tasks)).toEqual(['z', 'a', 'b']),
    );
    expect(result.current.board.columns.done.total).toBe(302);
    expect(move).toHaveBeenCalledWith('a', { status: 'done', position: 'end' });
  });
});

describe('useTaskCounts', () => {
  it('asks the API for the board’s counts under its filter and the reader’s day, and asks again once a move settles', async () => {
    const counts = { open: 41, doing: 0, done: 300, overdue: 2 };
    const findCounts = vi.fn(async () => counts);
    const { wrapper } = setup(async () => page([], 0), {
      findCounts,
      move: vi.fn(async () => task('a', 'done')),
    });
    const filter = { projectIds: ['p-1'] };
    const { result } = renderHook(
      () => ({ counts: useTaskCounts(filter, '2026-12-19'), move: useMoveTask() }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.counts.data).toEqual(counts));
    expect(findCounts).toHaveBeenCalledWith(filter, '2026-12-19');

    await act(async () => {
      await result.current.move.mutateAsync({ id: 'a', status: 'done', afterTaskId: null });
    });
    await waitFor(() => expect(findCounts).toHaveBeenCalledTimes(2));
  });
});

describe('a card written past the pages a column has read', () => {
  // To do holds 120 cards and the board read the first two; the server has
  // `new` (or a moved card) past them, at rank 'zz', on its third page.
  function server(extra: () => TaskEntity | null) {
    return async (status: TaskStatus, _filter: BoardFilter, cursor?: string) => {
      if (status !== 'todo') return page([], 0);
      const added = extra();
      const total = 120 + (added ? 1 : 0);
      if (!cursor) return page([task('a'), task('b')], total, 'after-b');
      if (cursor === 'after-b') return page([task('c')], total, 'after-c');
      return page(added ? [task('y'), added] : [task('y')], total);
    };
  }

  it('stays on the board after Add task at the foot, when the refetch ends before it, and Load more reaching it draws it once', async () => {
    let created: TaskEntity | null = null;
    const findColumn = vi.fn(server(() => created));
    const { wrapper, queryClient } = setup(findColumn, {
      create: vi.fn(async () => {
        created = task('new', 'todo', 'zz');
        return created;
      }),
    });
    // As on the console: another screen holds a walk of the tasks (To do's day), read beside the columns.
    holdWalk(queryClient, [task('a'), task('b'), task('c'), task('y')]);
    const { result } = renderHook(
      () => ({ board: useSuspenseBoardColumns({}), create: useCreateTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    await act(async () => {
      await result.current.create.mutateAsync({ title: 'new', status: 'todo' });
    });
    // The refetch after the create read page 1 again: it ends at `b`.
    await waitFor(() =>
      expect(findColumn.mock.calls.filter(([s]) => s === 'todo')).toHaveLength(2),
    );
    await waitFor(() => expect(result.current.board.columns.todo.total).toBe(121));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b', 'new']);

    act(() => result.current.board.columns.todo.showMore());
    await waitFor(() => expect(ids(result.current.board.columns.todo.tasks)).toContain('c'));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b', 'c', 'new']);
    act(() => result.current.board.columns.todo.showMore());
    await waitFor(() => expect(result.current.board.columns.todo.hasMore).toBe(false));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b', 'c', 'y', 'new']);
  });

  it('stays on the board after Move to the end of a column, the column’s count moving once', async () => {
    let moved: TaskEntity | null = null;
    const findColumn = vi.fn(async (status: TaskStatus, filter: BoardFilter, cursor?: string) =>
      status === 'done'
        ? page(moved ? [] : [task('d', 'done')], moved ? 0 : 1)
        : server(() => moved)(status, filter, cursor),
    );
    const { wrapper, queryClient } = setup(findColumn, {
      move: vi.fn(async () => {
        moved = task('d', 'todo', 'zz');
        return moved;
      }),
    });
    holdWalk(queryClient, [task('a'), task('b'), task('d', 'done')]);
    const { result } = renderHook(
      () => ({ board: useSuspenseBoardColumns({}), move: useMoveTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    await act(async () => {
      await result.current.move.mutateAsync({ id: 'd', status: 'todo', position: 'end' });
    });
    await waitFor(() =>
      expect(findColumn.mock.calls.filter(([s]) => s === 'todo')).toHaveLength(2),
    );
    await waitFor(() => expect(ids(result.current.board.columns.done.tasks)).toEqual([]));
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b', 'd']);
    expect(result.current.board.columns.todo.total).toBe(121);
  });

  it('leaves a card past the pages where it is when its dialog edits it: not drawn, not counted again', async () => {
    const far = task('y');
    const { wrapper, queryClient } = setup(
      server(() => null),
      {
        update: vi.fn(async () => task('y', 'todo', 'y')),
      },
    );
    holdWalk(queryClient, [task('a'), task('b'), task('c'), far]);
    const { result } = renderHook(
      () => ({ board: useSuspenseBoardColumns({}), update: useUpdateTask() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current).not.toBeNull());

    await act(async () => {
      await result.current.update.mutateAsync({ id: 'y', input: { title: 'renamed' } });
    });
    expect(ids(result.current.board.columns.todo.tasks)).toEqual(['a', 'b']);
    expect(result.current.board.columns.todo.total).toBe(120);
  });

  it('writes nothing into a column for a card past its pages that the client never drew there', () => {
    // Breaks if an edit to a card the column has not read yet draws it after
    // the last card loaded and keeps it there, out of its place, until the
    // pages reach it: the hook-level test above cannot see it, because the
    // refetch that follows puts the column back.
    const queryClient = new QueryClient();
    const key = tasksKeys.column('todo', {});
    const column = { pages: [page([task('a'), task('b')], 120, 'after-b')], pageParams: [null] };
    queryClient.setQueryData(key, column);

    placeInColumns(queryClient, 'y', task('y'), task('y'));

    expect(queryClient.getQueryData(key)).toBe(column);
    expect(queryClient.getQueryData(tasksKeys.placedIn('todo', {}))).toBeUndefined();
  });
});
