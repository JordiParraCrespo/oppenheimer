import { heyApiSdk } from '@oppenheimer/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksRepository } from '../tasks.repository';

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: { findTasks: vi.fn(), findTask: vi.fn(), findTaskBreakdown: vi.fn() },
}));

/**
 * The task list as the console reads it now that `GET /tasks` answers a page
 * at a time: a filter reaches the API as its query, a walk follows the cursor
 * and says when it stopped short rather than drawing some tasks as all of
 * them, a task that is gone is null rather than a failure, and the counts per
 * project and milestone arrive keyed by id.
 */

const ok = (data: unknown) => ({ data, response: { status: 200 } }) as never;
const failed = (status: number) =>
  ({ error: { status, title: 'No' }, response: { status } }) as never;

function row(id: string) {
  return {
    id,
    projectId: 'p-1',
    status: 'todo',
    rank: id,
    title: id,
    notes: '',
    sessions: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    version: 1,
    origin: 'person',
    offTodo: false,
  };
}

const page = (ids: string[], nextCursor: string | null, total = ids.length) =>
  ok({ data: ids.map(row), meta: { total, limit: 200, nextCursor } });

describe('TasksRepository, the task list', () => {
  let repository: TasksRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new TasksRepository();
  });

  it('sends each filter as the query the API reads', async () => {
    vi.mocked(heyApiSdk.findTasks).mockResolvedValueOnce(page(['a'], null));

    await repository.findPage(
      {
        projectId: 'p-1',
        statuses: ['todo', 'doing'],
        blocked: false,
        blockedOrDoing: true,
        awaitingTriage: true,
        todo: { day: '2026-12-19', today: '2026-12-18', timeZone: 'Europe/Madrid' },
      },
      'c-1',
      20,
    );

    expect(vi.mocked(heyApiSdk.findTasks).mock.calls[0]?.[0]?.query).toEqual({
      projectId: 'p-1',
      status: 'todo,doing',
      blocked: 'false',
      blockedOrDoing: 'true',
      awaitingTriage: 'true',
      todoDay: '2026-12-19',
      today: '2026-12-18',
      timeZone: 'Europe/Madrid',
      limit: 20,
      cursor: 'c-1',
    });
  });

  it('walks every page by its cursor at the largest page, each task once', async () => {
    vi.mocked(heyApiSdk.findTasks)
      .mockResolvedValueOnce(page(['a', 'b'], 'c-1', 3))
      .mockResolvedValueOnce(page(['b', 'c'], null, 3));

    const walk = await repository.findEvery({ dueFrom: '2026-12-01', dueTo: '2026-12-31' });

    expect(walk.tasks.map((task) => task.id)).toEqual(['a', 'b', 'c']);
    expect(walk.stoppedShort).toBeNull();
    expect(vi.mocked(heyApiSdk.findTasks).mock.calls.map(([options]) => options?.query)).toEqual([
      { dueFrom: '2026-12-01', dueTo: '2026-12-31', limit: 200 },
      { dueFrom: '2026-12-01', dueTo: '2026-12-31', limit: 200, cursor: 'c-1' },
    ]);
  });

  it('keeps what it read and says it stopped short when a later page fails', async () => {
    vi.mocked(heyApiSdk.findTasks)
      .mockResolvedValueOnce(page(['a'], 'c-1', 2))
      .mockResolvedValueOnce(failed(503));

    const walk = await repository.findEvery({ awaitingTriage: true });

    expect(walk.tasks.map((task) => task.id)).toEqual(['a']);
    expect(walk.stoppedShort?.message).toBe('Not every task could be loaded');
  });

  it('fails the read when the first page fails, rather than answering no tasks', async () => {
    vi.mocked(heyApiSdk.findTasks).mockResolvedValueOnce(failed(503));

    await expect(repository.findEvery({ awaitingTriage: true })).rejects.toThrow();
  });

  it('reads a task that is gone as null, and any other failure as a failure', async () => {
    vi.mocked(heyApiSdk.findTask)
      .mockResolvedValueOnce(failed(404))
      .mockResolvedValueOnce(failed(500))
      .mockResolvedValueOnce(ok(row('t-1')));

    expect(await repository.findOne('t-1')).toBeNull();
    await expect(repository.findOne('t-1')).rejects.toThrow();
    expect((await repository.findOne('t-1'))?.id).toBe('t-1');
  });

  it('keys the counts per project and per milestone by id', async () => {
    vi.mocked(heyApiSdk.findTaskBreakdown).mockResolvedValueOnce(
      ok({
        total: 5,
        projects: [{ projectId: 'p-1', total: 5, done: 2 }],
        milestones: [{ milestoneId: 'm-1', total: 3, done: 1 }],
      }),
    );

    expect(await repository.findBreakdown()).toEqual({
      total: 5,
      byProject: { 'p-1': { total: 5, done: 2 } },
      byMilestone: { 'm-1': { total: 3, done: 1 } },
    });
  });
});
