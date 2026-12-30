import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { seedStoredPullRequests } from '../../support/db';

interface QueuePage {
  data: { number: number; title: string }[];
  meta: { total: number; page: number; limit: number; totalPages: number };
  scopes: { all: number };
  syncing: boolean;
  syncedAt: string | null;
}

/**
 * `GET /pulls` reads the stored queue in SQL. It used to list every open
 * pull request from GitHub on each read, whole, with nothing to page: past
 * a page the console held all of them, and a search ran in the browser. Now
 * it pages in the queue's order, every row once across the pages; a search
 * is the server's, with `%` and `_` read as themselves; and the answer says
 * how fresh it is.
 */
test.describe('the stored pull request queue', () => {
  test('pages in the queue order, searches literally, and says how fresh it is', async () => {
    const { api, userId } = await signedUpContext('pull-queue', { verified: true });
    const githubRepoId = 900_000_000 + Math.floor(Math.random() * 99_999_999);
    await seedStoredPullRequests(userId, githubRepoId, 'acme/queue', [
      ...Array.from({ length: 23 }, (_, index) => ({
        number: index + 1,
        title: `Change ${index + 1}`,
        hoursOpen: 100 - index,
      })),
      { number: 30, title: 'Raise the cap to 100%', lane: 'deep', hoursOpen: 1 },
      { number: 31, title: 'Rename user_id', lane: 'medium', hoursOpen: 1 },
    ]);
    const read = async (params: Record<string, string | number>) => {
      const response = await api.get('/api/v1/pulls', { params });
      expect(response.status(), await response.text()).toBe(200);
      return (await response.json()) as QueuePage;
    };

    const first = await read({ limit: 10 });
    expect(first.meta).toEqual({ total: 25, page: 1, limit: 10, totalPages: 3 });
    expect(first.syncing).toBe(false);
    expect(first.syncedAt).not.toBeNull();
    // The deep lane first, then medium, then the longest wait.
    expect(first.data.slice(0, 3).map((pull) => pull.number)).toEqual([30, 31, 1]);

    const seen = [...first.data];
    for (let page = 2; page <= first.meta.totalPages; page += 1) {
      seen.push(...(await read({ limit: 10, page })).data);
    }
    expect(new Set(seen.map((pull) => pull.number)).size).toBe(25);

    const percent = await read({ q: '100%' });
    expect(percent.data.map((pull) => pull.number)).toEqual([30]);
    const underscore = await read({ q: 'user_id' });
    expect(underscore.data.map((pull) => pull.number)).toEqual([31]);
    expect((await read({ q: '#7' })).data.map((pull) => pull.number)).toEqual([7]);
    // The counts are the search's too.
    expect(percent.scopes.all).toBe(1);

    const refused = await api.get('/api/v1/pulls', { params: { q: 'a'.repeat(201) } });
    expect(refused.status()).toBe(400);
  });
});
