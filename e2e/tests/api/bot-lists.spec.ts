import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { insertPendingBotApproval, query } from '../../support/db';

/**
 * A bot's three lists, through the deployed API: an instructions history,
 * its Needs input cards and the follow-ups it keeps. Each answered one
 * capped array, so past 100 revisions, 50 cards or 50 follow-ups the older
 * ones could not be reached, and the panel's Watching read every status to
 * draw the active ones. Each list now walks newest first by cursor, every
 * row once, a cursor is refused outside the list it was read from, and the
 * follow-ups answer their count in the status asked.
 */

interface Page<T, Meta = Record<string, never>> {
  data: T[];
  meta: { limit: number; nextCursor: string | null } & Meta;
}

type Api = Awaited<ReturnType<typeof signedUpContext>>['api'];

async function walk<T, Meta>(
  api: Api,
  path: string,
  params: Record<string, string | number>,
): Promise<Page<T, Meta>[]> {
  const pages: Page<T, Meta>[] = [];
  let cursor: string | null = null;
  do {
    const answer = await api.get(path, { params: cursor ? { ...params, cursor } : params });
    expect(answer.status(), await answer.text()).toBe(200);
    const page = (await answer.json()) as Page<T, Meta>;
    pages.push(page);
    cursor = page.meta.nextCursor;
    // A cursor that does not move would loop for ever: fail on it instead.
  } while (cursor && pages.length < 10);
  return pages;
}

async function newBot(api: Api): Promise<string> {
  const created = await api.post('/api/v1/bots', { data: { provider: 'glm' } });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

test('walks an instructions history longer than a page, newest first, each revision once', async () => {
  const { api } = await signedUpContext('botlistsrevisions');
  const botId = await newBot(api);
  for (let revision = 1; revision <= 6; revision += 1) {
    const saved = await api.put(`/api/v1/bots/${botId}/documents/instructions`, {
      data: { content: `Version ${revision + 1}`, baseRevision: revision },
    });
    expect(saved.status(), await saved.text()).toBe(200);
  }

  const pages = await walk<{ revision: number }, Record<string, never>>(
    api,
    `/api/v1/bots/${botId}/documents/instructions/revisions`,
    { limit: 3 },
  );
  expect(pages.map((page) => page.data.map((row) => row.revision))).toEqual([
    [7, 6, 5],
    [4, 3, 2],
    [1],
  ]);
  expect(pages.at(-1)?.meta.nextCursor).toBeNull();

  // A cursor read off the instructions does not page another document.
  const other = await api.get(`/api/v1/bots/${botId}/documents/soul/revisions`, {
    params: { cursor: pages[0]?.meta.nextCursor as string },
  });
  expect(other.status(), await other.text()).toBe(400);
});

test('walks 52 decided cards past one page of 50, newest first, each once, in one status or all', async () => {
  const { api } = await signedUpContext('botlistsapprovals');
  const botId = await newBot(api);
  const ids = (
    await query<{ id: string }>(
      `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
            console AS (
              INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
              SELECT $1, bot."organizationId", $1, 'console' FROM bot
              ON CONFLICT (id) DO NOTHING
            ),
            turn AS (
              INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
              SELECT bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5' FROM bot
              RETURNING id, "organizationId"
            )
       INSERT INTO bot_approval ("organizationId", "botId", "turnId", tool, summary, input, status,
         "decidedAt", "createdAt")
       SELECT turn."organizationId", $1, turn.id, 'start_session', 'Card ' || n, '{}'::jsonb,
              'denied', now(), now() - n * interval '1 second'
         FROM turn, generate_series(1, 52) AS n
       RETURNING id`,
      [botId],
    )
  ).map((row) => row.id);

  // A bot holds one pending card at most: the newest, on the first page of all.
  const pending = await insertPendingBotApproval(botId, 'start_session', 'Start it');

  const path = `/api/v1/bots/${botId}/approvals`;
  const denied = await walk<{ id: string }, Record<string, never>>(api, path, {
    status: 'denied',
  });
  expect(denied.map((page) => page.data.length)).toEqual([50, 2]);
  expect(denied.flatMap((page) => page.data.map((row) => row.id))).toEqual(ids);

  const all = await walk<{ id: string }, Record<string, never>>(api, path, {});
  expect(all.map((page) => page.data.length)).toEqual([50, 3]);
  expect(all.flatMap((page) => page.data.map((row) => row.id))).toEqual([pending, ...ids]);
});

test("pages a bot's follow-ups by status: one watched under 55 newer ended ones, and the count", async () => {
  const { api } = await signedUpContext('botlistsfollowups');
  const botId = await newBot(api);
  // One watched since an hour ago, then 55 cancelled since, each a second apart.
  const rows = await query<{ id: string; status: string }>(
    `WITH bot AS (SELECT "organizationId" FROM bot WHERE id = $1),
          console AS (
            INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
            SELECT $1, bot."organizationId", $1, 'console' FROM bot
            ON CONFLICT (id) DO NOTHING
          ),
          turn AS (
            INSERT INTO bot_turn ("organizationId", "botId", "conversationId", status, provider, model)
            SELECT bot."organizationId", $1, $1, 'completed', 'glm', 'glm-5' FROM bot
            RETURNING id, "organizationId"
          )
     INSERT INTO bot_follow_up ("organizationId", "botId", "originTurnId", "conversationId", target,
       "conditionKey", notify, status, "nextCheckAt", "deadlineAt", "endedAt", "createdAt")
     SELECT turn."organizationId", $1, turn.id, $1, 'Target ' || n,
            md5('Target ' || n) || md5('Target ' || n), 'changes',
            CASE WHEN n = 0 THEN 'active' ELSE 'cancelled' END,
            CASE WHEN n = 0 THEN now() + interval '5 minutes' END,
            now() - interval '1 hour' + n * interval '1 second' + interval '20 hours',
            CASE WHEN n = 0 THEN NULL ELSE now() END,
            now() - interval '1 hour' + n * interval '1 second'
       FROM turn, generate_series(0, 55) AS n
     RETURNING id, status`,
    [botId],
  );
  const watched = rows.find((row) => row.status === 'active')?.id;
  const cancelled = rows
    .filter((row) => row.status === 'cancelled')
    .map((row) => row.id)
    .reverse();

  const path = `/api/v1/bots/${botId}/follow-ups`;
  const [active, ...beyond] = await walk<{ id: string }, { total: number }>(api, path, {
    status: 'active',
    limit: 3,
  });
  expect(beyond).toEqual([]);
  expect(active?.data.map((row) => row.id)).toEqual([watched]);
  expect(active?.meta).toEqual({ limit: 3, nextCursor: null, total: 1 });

  const ended = await walk<{ id: string }, { total: number }>(api, path, { status: 'cancelled' });
  expect(ended.map((page) => [page.data.length, page.meta.total])).toEqual([
    [50, 55],
    [5, 55],
  ]);
  expect(ended.flatMap((page) => page.data.map((row) => row.id))).toEqual(cancelled);

  // A cursor read in one status does not page another.
  const crossed = await api.get(path, {
    params: { status: 'active', cursor: ended[0]?.meta.nextCursor as string },
  });
  expect(crossed.status(), await crossed.text()).toBe(400);
});
