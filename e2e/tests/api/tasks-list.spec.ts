import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';

interface TaskRow {
  id: string;
  status: string;
  rank: string;
  title: string;
  projectId: string;
}

interface ListPage {
  data: TaskRow[];
  meta: { total: number; limit: number; nextCursor: string | null };
}

async function list(
  api: APIRequestContext,
  params: Record<string, string | number> = {},
): Promise<ListPage> {
  const answer = await api.get('/api/v1/tasks', { params });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as ListPage;
}

/**
 * `GET /tasks` answers a page at a time on the real API: walked by its cursor
 * in board order, each task once, with how many match; narrowed to a window
 * of due dates (the calendar's), to some columns and to the tasks To do lists
 * on a day; and a cursor it did not issue is refused. `GET /plan/breakdown`
 * counts the tasks per project and milestone without listing one.
 */
test.describe('The task list', () => {
  test('walks every task a page at a time, narrows by due dates, columns and To do’s day, and counts per project', async () => {
    const { api } = await signedUpContext('tasklist', { verified: true });
    const create = async (data: Record<string, unknown>) => {
      const created = await api.post('/api/v1/tasks', { data });
      expect(created.status(), await created.text()).toBe(201);
      return (await created.json()) as TaskRow;
    };
    const made: TaskRow[] = [];
    for (let n = 0; n < 7; n += 1) made.push(await create({ title: `Task ${n}`, status: 'todo' }));
    made.push(await create({ title: 'Due in the window', status: 'doing', dueDate: '2026-12-20' }));
    made.push(await create({ title: 'Due after it', status: 'todo', dueDate: '2027-01-15' }));
    made.push(await create({ title: 'On the day', status: 'review', focusDate: '2026-12-19' }));
    made.push(await create({ title: 'Done', status: 'done' }));

    const first = await list(api, { limit: 4 });
    expect([first.data.length, first.meta.total, first.meta.limit]).toEqual([4, 11, 4]);
    const walked = [...first.data];
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const next = await list(api, { limit: 4, cursor });
      walked.push(...next.data);
      cursor = next.meta.nextCursor;
    }
    expect(walked.map((task) => task.id).sort()).toEqual(made.map((task) => task.id).sort());
    // Board order: by column as stored, each by rank.
    const keys = walked.map((task) => `${task.status} ${task.rank}`);
    expect(keys).toEqual([...keys].sort());

    const titles = async (params: Record<string, string>) =>
      (await list(api, params)).data.map((task) => task.title).sort();
    expect(await titles({ dueFrom: '2026-12-01', dueTo: '2026-12-31' })).toEqual([
      'Due in the window',
    ]);
    expect(await titles({ status: 'review,done' })).toEqual(['Done', 'On the day']);
    expect(
      await titles({ todoDay: '2026-12-19', today: '2026-12-19', timeZone: 'Europe/Madrid' }),
    ).toEqual(['On the day']);

    const breakdown = await api.get('/api/v1/plan/breakdown');
    expect(breakdown.status(), await breakdown.text()).toBe(200);
    expect(await breakdown.json()).toEqual({
      total: 11,
      projects: [{ projectId: made[0]?.projectId, total: 11, done: 1 }],
      milestones: [],
    });

    // A cursor it did not issue, a board column's among them, is refused; so is half a day.
    const column = await api.get('/api/v1/plan/columns/todo', { params: { limit: 1 } });
    const columnCursor = ((await column.json()) as ListPage).meta.nextCursor ?? '';
    const refused: Record<string, string | number>[] = [
      { cursor: 'not-a-cursor' },
      { cursor: columnCursor },
      { todoDay: '2026-12-19' },
      { limit: 201 },
    ];
    for (const params of refused) {
      expect((await api.get('/api/v1/tasks', { params })).status()).toBe(400);
    }

    await api.dispose();
  });
});
