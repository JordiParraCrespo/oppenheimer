import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';

interface ProjectRow {
  id: string;
  name: string;
  isUnassigned: boolean;
}

interface ListPage {
  data: ProjectRow[];
  meta: { total: number; limit: number; nextCursor: string | null };
}

async function list(
  api: APIRequestContext,
  params: Record<string, string | number> = {},
): Promise<ListPage> {
  const answer = await api.get('/api/v1/projects', { params });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as ListPage;
}

/**
 * `GET /projects` answers a page at a time on the real API: walked by its
 * cursor, newest first, each project once, with how many match; searched on
 * the server, where `%` and `_` are letters and not wildcards; and a cursor it
 * did not issue is refused.
 */
test.describe('The project list', () => {
  test('walks every project a page at a time and searches by name, literally', async () => {
    const { api } = await signedUpContext('projectlist', { verified: true });
    const names = ['Alpha', 'Beta', '50% off', '50x off', 'snake_case', 'snakeXcase'];
    for (const name of names) {
      const created = await api.post('/api/v1/projects', { data: { name, repositories: [] } });
      expect(created.status(), await created.text()).toBe(201);
    }

    const first = await list(api, { limit: 2 });
    expect(first.data).toHaveLength(2);
    const walked = [...first.data];
    let cursor = first.meta.nextCursor;
    while (cursor) {
      const next = await list(api, { limit: 2, cursor });
      walked.push(...next.data);
      cursor = next.meta.nextCursor;
    }
    expect(new Set(walked.map((project) => project.id)).size).toBe(first.meta.total);
    for (const name of names) expect(walked.map((project) => project.name)).toContain(name);

    expect((await list(api, { q: '50%' })).data.map((project) => project.name)).toEqual([
      '50% off',
    ]);
    expect((await list(api, { q: 'snake_' })).data.map((project) => project.name)).toEqual([
      'snake_case',
    ]);
    // The client says the search matches its own label for Unassigned (which a
    // person may have renamed); Unassigned is provisioned from the outbox.
    await expect
      .poll(async () =>
        (await list(api, { q: 'nothing-like-it', unassigned: 'true' })).data.map(
          (project) => project.isUnassigned,
        ),
      )
      .toEqual([true]);

    const forged = await api.get('/api/v1/projects', { params: { cursor: 'not-a-cursor' } });
    expect(forged.status()).toBe(400);
  });
});
