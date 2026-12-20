import { expect, test } from '@playwright/test';
import { getSession, signedUpContext } from '../../support/auth';
import { insertClosedSessions } from '../../support/db';

/**
 * The sidebar's two reads of `GET /sessions`, through the deployed API: the
 * live set whole (`resolved=false`), and the closed sessions a page at a
 * time by cursor (`resolved=true`), searched on the server (`q`). The live
 * read once walked every closed session too, which piled up with every
 * delete; a closed walk that let a live one in, skipped one or repeated one
 * would draw a Deleted section that lies; a search that read `%` or `_` as a
 * wildcard matched sessions nobody typed, and a NUL in it was a 500.
 */

interface SessionsPage {
  data: { id: string; name: string; lifecycle: string }[];
  meta: { limit: number; total?: number; nextCursor: string | null };
}

type Api = Awaited<ReturnType<typeof signedUpContext>>['api'];

async function walk(api: Api, params: Record<string, string | number>): Promise<SessionsPage[]> {
  const pages: SessionsPage[] = [];
  let cursor: string | null = null;
  do {
    const answer = await api.get('/api/v1/sessions', {
      params: cursor ? { ...params, cursor } : params,
    });
    expect(answer.status(), await answer.text()).toBe(200);
    const page = (await answer.json()) as SessionsPage;
    pages.push(page);
    cursor = page.meta.nextCursor;
    // A cursor that does not move would loop for ever: fail on it instead.
  } while (cursor && pages.length < 10);
  return pages;
}

async function workspace(prefix: string) {
  const { api, userId } = await signedUpContext(prefix);
  const { session } = (await (await getSession(api)).json()) as {
    session: { activeOrganizationId: string };
  };
  return { api, userId, organizationId: session.activeOrganizationId };
}

test.describe('Closed sessions', () => {
  test('walks 62 closed sessions past two pages, each once, and none of the live ones', async () => {
    const { api, userId, organizationId } = await workspace('closedwalk');
    await insertClosedSessions(organizationId, userId, {
      closed: 60,
      named: ['Fix 100% CPU', 'Fix 1000 CPU'],
      open: 3,
    });

    const pages = await walk(api, { resolved: 'true', limit: 25 });
    expect(pages.map((page) => page.data.length)).toEqual([25, 25, 12]);
    // The first page counts, so the sidebar's heading says how many; a
    // cursor's page never does.
    expect(pages[0]?.meta.total).toBe(62);
    expect(pages[1]?.meta.total).toBeUndefined();
    const rows = pages.flatMap((page) => page.data);
    expect(new Set(rows.map((row) => row.id)).size).toBe(62);
    expect(rows.every((row) => row.lifecycle === 'resolved')).toBe(true);

    const live = await walk(api, { resolved: 'false', limit: 100 });
    expect(live.flatMap((page) => page.data.map((row) => row.name)).sort()).toEqual([
      'Open 0000',
      'Open 0001',
      'Open 0002',
    ]);
  });

  test('searches the closed sessions on the server, its wildcards taken literally', async () => {
    const { api, userId, organizationId } = await workspace('closedsearch');
    await insertClosedSessions(organizationId, userId, {
      closed: 30,
      named: ['Fix 100% CPU', 'Fix 1000 CPU', 'snake_case keys', 'snakeXcase keys'],
      open: 1,
    });
    const names = async (q: string) =>
      (await walk(api, { resolved: 'true', q, limit: 25 }))
        .flatMap((page) => page.data.map((row) => row.name))
        .sort();

    expect(await names('100%')).toEqual(['Fix 100% CPU']);
    expect(await names('E_C')).toEqual(['snake_case keys']);
    // Case-insensitive, and past the first page: 30 match, a page holds 25.
    expect(await names('CLOSED 00')).toHaveLength(30);
    // The search reads only the closed set it is asked of.
    expect(await names('open')).toEqual([]);
    // The project's name matches too, as the browser's search does.
    expect(await names('closed sessions')).toHaveLength(34);
    // A NUL is dropped, not a 500.
    expect(await names('snake\u0000_case')).toEqual(['snake_case keys']);

    const tooLong = await api.get('/api/v1/sessions', {
      params: { resolved: 'true', q: 'a'.repeat(201) },
      failOnStatusCode: false,
    });
    expect(tooLong.status()).toBe(400);
  });
});
