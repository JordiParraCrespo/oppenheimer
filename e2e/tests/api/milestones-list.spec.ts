import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';

interface MilestoneRow {
  id: string;
  name: string;
  projectId: string;
}

interface ListPage {
  data: MilestoneRow[];
  meta: { total: number; limit: number; nextCursor: string | null };
}

async function list(
  api: APIRequestContext,
  params: Record<string, string | number> = {},
): Promise<ListPage> {
  const answer = await api.get('/api/v1/milestones', { params });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as ListPage;
}

/**
 * `GET /milestones` answers a page at a time on the real API: walked by its
 * cursor, oldest first, each milestone once, with how many match; narrowed to
 * some projects and searched on the server, where `%` and `_` are letters;
 * `GET /milestones/:id` names one whatever page it is on; and a cursor the
 * list did not issue is refused.
 */
test.describe('The milestone list', () => {
  test('walks the milestones a page at a time, narrows by project and searches literally', async () => {
    const { api } = await signedUpContext('milestonelist', { verified: true });
    const project = async (name: string) => {
      const created = await api.post('/api/v1/projects', { data: { name, repositories: [] } });
      expect(created.status(), await created.text()).toBe(201);
      return ((await created.json()) as { id: string }).id;
    };
    const web = await project('Web');
    const api2 = await project('Api');
    const made: MilestoneRow[] = [];
    for (const [name, projectId] of [
      ['50% off', web],
      ['50x off', web],
      ['snake_case', web],
      ['snakeXcase', api2],
      ['Launch', api2],
    ] as const) {
      const created = await api.post('/api/v1/milestones', { data: { name, projectId } });
      expect(created.status(), await created.text()).toBe(201);
      made.push((await created.json()) as MilestoneRow);
    }

    const first = await list(api, { limit: 2 });
    expect([first.data.length, first.meta.total]).toEqual([2, made.length]);
    const walked = [...first.data];
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const next = await list(api, { limit: 2, cursor });
      walked.push(...next.data);
      cursor = next.meta.nextCursor;
    }
    expect(walked.map((row) => row.id)).toEqual(made.map((row) => row.id));

    const names = async (params: Record<string, string>) =>
      (await list(api, params)).data.map((row) => row.name);
    expect(await names({ q: '50%' })).toEqual(['50% off']);
    expect(await names({ q: 'snake_' })).toEqual(['snake_case']);
    expect(await names({ projectIds: api2 })).toEqual(['snakeXcase', 'Launch']);
    expect(await names({ projectIds: `${web},${api2}`, q: 'launch' })).toEqual(['Launch']);

    const one = await api.get(`/api/v1/milestones/${made[4].id}`);
    expect(one.status(), await one.text()).toBe(200);
    expect(((await one.json()) as MilestoneRow).name).toBe('Launch');

    const forged = await api.get('/api/v1/milestones', { params: { cursor: 'not-a-cursor' } });
    expect(forged.status()).toBe(400);
  });
});
