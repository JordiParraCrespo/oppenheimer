import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';

interface TaskRow {
  id: string;
  status: string;
  rank: string;
  title: string;
  projectId: string;
}

interface ColumnPage {
  data: TaskRow[];
  meta: { total: number; limit: number; nextCursor: string | null };
}

async function column(
  api: APIRequestContext,
  status: string,
  params: Record<string, string | number> = {},
): Promise<ColumnPage> {
  const answer = await api.get(`/api/v1/plan/columns/${status}`, { params });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as ColumnPage;
}

/**
 * The Plan board reads a column at a time, on the real API: a column holding
 * more than a page is walked to its end by its cursor, in board order, with
 * every card once and its count from the first page; the board's project
 * filter narrows the cards and the count together; and a cursor that is not
 * one, or is another column's, is refused rather than read as the start. The
 * header's counts come from the same filter, overdue turning at the reader's
 * midnight, and Move to lands a card at the end of a column it never read.
 */
test.describe('Plan columns', () => {
  test('walk a column past one page in board order, each card once, with its count', async () => {
    const { api } = await signedUpContext('plancolumns', { verified: true });
    const create = async (title: string, status: string) => {
      const created = await api.post('/api/v1/tasks', { data: { title, status } });
      expect(created.status(), await created.text()).toBe(201);
      return (await created.json()) as TaskRow;
    };
    const todo: TaskRow[] = [];
    for (let n = 0; n < 55; n += 1) todo.push(await create(`To do ${n}`, 'todo'));
    for (let n = 0; n < 3; n += 1) await create(`Doing ${n}`, 'doing');

    const first = await column(api, 'todo');
    expect(first.meta.total).toBe(55);
    expect(first.meta.limit).toBe(50);
    expect(first.data).toHaveLength(50);
    expect(first.meta.nextCursor).toEqual(expect.any(String));

    const walked: TaskRow[] = [...first.data];
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const next = await column(api, 'todo', { limit: 20, cursor });
      expect(next.meta.total).toBe(55);
      walked.push(...next.data);
      cursor = next.meta.nextCursor;
    }
    expect(walked.map((task) => task.id).sort()).toEqual(todo.map((task) => task.id).sort());
    const ranks = walked.map((task) => task.rank);
    expect(ranks).toEqual([...ranks].sort());
    expect(walked.every((task) => task.status === 'todo')).toBe(true);

    const doing = await column(api, 'doing');
    expect([doing.data.length, doing.meta.total, doing.meta.nextCursor]).toEqual([3, 3, null]);

    // Narrowed to the cards' project the column is the same; to another, it is empty with a 0.
    const projectId = todo[0]?.projectId ?? '';
    expect((await column(api, 'todo', { projectIds: projectId, limit: 5 })).meta.total).toBe(55);
    const elsewhere = await column(api, 'todo', {
      projectIds: '00000000-0000-4000-8000-000000000000',
    });
    expect([elsewhere.data, elsewhere.meta.total]).toEqual([[], 0]);

    // A cursor that is not one, or that another column handed out, is refused.
    const junk = await api.get('/api/v1/plan/columns/todo', { params: { cursor: 'not-a-cursor' } });
    expect(junk.status()).toBe(400);
    const foreign = await api.get('/api/v1/plan/columns/doing', {
      params: { cursor: first.meta.nextCursor ?? '' },
    });
    expect(foreign.status()).toBe(400);
    expect((await api.get('/api/v1/plan/columns/later')).status()).toBe(400);

    await api.dispose();
  });

  test('count the board under its filter, overdue by the reader’s day, and add up with the columns', async () => {
    const { api } = await signedUpContext('plancounts', { verified: true });
    const create = async (data: Record<string, unknown>) => {
      const created = await api.post('/api/v1/tasks', { data });
      expect(created.status(), await created.text()).toBe(201);
      return (await created.json()) as TaskRow;
    };
    const late = await create({ title: 'Due yesterday', status: 'todo', dueDate: '2026-12-18' });
    await create({ title: 'Due today', status: 'doing', dueDate: '2026-12-19', dueTime: '00:30' });
    await create({ title: 'Late but done', status: 'done', dueDate: '2026-12-01' });
    await create({ title: 'No date', status: 'review' });

    const counts = async (params: Record<string, string>) => {
      const answer = await api.get('/api/v1/plan/counts', { params });
      expect(answer.status(), await answer.text()).toBe(200);
      return answer.json();
    };
    expect(await counts({ today: '2026-12-19' })).toEqual({
      open: 3,
      doing: 1,
      done: 1,
      overdue: 1,
    });
    expect((await counts({ today: '2026-12-18' })).overdue).toBe(0);
    expect((await counts({ today: '2026-12-20' })).overdue).toBe(2);
    expect(
      await counts({ today: '2026-12-19', projectIds: '00000000-0000-4000-8000-000000000000' }),
    ).toEqual({ open: 0, doing: 0, done: 0, overdue: 0 });

    let columns = 0;
    for (const status of ['todo', 'doing', 'review', 'done']) {
      columns += (await column(api, status, { limit: 1 })).meta.total;
    }
    expect(columns).toBe(4);
    expect((await api.get('/api/v1/plan/counts')).status()).toBe(400);

    // Move to: the end of a column, past every card, without naming the last one.
    const moved = await api.post(`/api/v1/tasks/${late.id}/move`, {
      data: { status: 'done', position: 'end' },
    });
    expect(moved.status(), await moved.text()).toBe(200);
    const done = await column(api, 'done');
    expect(done.data.map((task) => task.title)).toEqual(['Late but done', 'Due yesterday']);
    const both = await api.post(`/api/v1/tasks/${late.id}/move`, {
      data: { status: 'todo', position: 'end', afterTaskId: null },
    });
    expect(both.status()).toBe(400);

    await api.dispose();
  });
});
