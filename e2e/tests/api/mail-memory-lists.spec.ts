import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { query } from '../../support/db';

/**
 * Two of Settings' lists, through the deployed API: the scheduled mail a
 * person's bots will send (Settings → Mail) and the facts their bots learned
 * about them (Settings → Memory). The first answered the soonest 100 sends
 * and cut the rest; the second answered every fact of every bot at once.
 * Each now walks by cursor, every row once in the order the list shows
 * (soonest first; newest first across the bots), and a cursor from another
 * list, or one whose time is no instant, is a 400. The rows are written
 * straight into the database: the stack has no Gmail to schedule against,
 * and a bot saves facts only in a turn.
 */

interface Page<T, Meta = Record<string, never>> {
  data: T[];
  meta: { limit: number; nextCursor: string | null } & Meta;
}

type Api = Awaited<ReturnType<typeof signedUpContext>>['api'];

async function walk<T, Meta = Record<string, never>>(
  api: Api,
  path: string,
  params: Record<string, string | number> = {},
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

/** A cursor shaped like the list's own, its time a day no calendar has. */
function forged(list: string): string {
  return Buffer.from(
    JSON.stringify({ s: list, k: '2027-02-31 09:00:00+00', i: crypto.randomUUID() }),
    'utf8',
  ).toString('base64url');
}

test('walks 105 scheduled sends past two pages, soonest first, each once', async () => {
  const { api, userId } = await signedUpContext('mailschedulewalk');
  const botId = await newBot(api);
  // Pairs share a time to the microsecond, so the id breaks the tie; days
  // ahead, so the stack's minute job sends none of them while the walk runs.
  const sends = await query<{ id: string }>(
    `WITH sent AS (
       INSERT INTO mail_send ("organizationId", "userId", "botId", "approvalId", kind, "accountEmail",
                              recipients, subject, status, "scheduledFor", plan)
       SELECT bot."organizationId", $2, $1, gen_random_uuid(), 'new', 'ana@acme.test',
              ARRAY['bo@client.test'], 'Send ' || n, 'scheduled',
              date_trunc('second', now()) + interval '3 days' + (n / 2) * interval '1.000001 seconds',
              '{}'::jsonb
         FROM bot, generate_series(1, 105) AS n
        WHERE bot.id = $1
       RETURNING id, "scheduledFor"
     )
     SELECT id FROM sent ORDER BY "scheduledFor", id`,
    [botId, userId],
  );
  expect(sends).toHaveLength(105);

  const pages = await walk<{ id: string; subject: string }>(api, '/api/v1/mail/scheduled');
  expect(pages.map((page) => [page.data.length, page.meta.limit])).toEqual([
    [50, 50],
    [50, 50],
    [5, 50],
  ]);
  expect(pages.flatMap((page) => page.data.map((row) => row.id))).toEqual(
    sends.map((row) => row.id),
  );

  const small = await walk<{ id: string }>(api, '/api/v1/mail/scheduled', { limit: 100 });
  expect(small.map((page) => page.data.length)).toEqual([100, 5]);

  for (const cursor of [forged('scheduled'), forged('person-facts'), 'not-a-cursor']) {
    const refused = await api.get('/api/v1/mail/scheduled', { params: { cursor } });
    expect(refused.status(), await refused.text()).toBe(400);
  }
  const tooMany = await api.get('/api/v1/mail/scheduled', { params: { limit: 101 } });
  expect(tooMany.status(), await tooMany.text()).toBe(400);
});

test('walks 55 facts about the person across three of their bots, newest first, each once, and counts them', async () => {
  const { api } = await signedUpContext('personfactswalk');
  const bots = [await newBot(api), await newBot(api), await newBot(api)];
  // Spread over the bots, newest every few seconds, pairs on one bot tied to
  // the microsecond; and a fact the first bot keeps for itself, which is not
  // about the person.
  const facts = await query<{ id: string }>(
    `WITH kept AS (
       INSERT INTO bot_memory_fact ("organizationId", "botId", content, source, tier, scope, "createdAt", "updatedAt")
       SELECT bot."organizationId", bot.id, 'Fact ' || n, 'bot', 'profile', 'person',
              date_trunc('second', now()) - interval '1 day' + (n / 2) * interval '1.000001 seconds',
              now()
         FROM generate_series(1, 55) AS n
         JOIN bot ON bot.id = ($1::uuid[])[1 + (n / 2) % 3]
       RETURNING id, "createdAt"
     )
     SELECT id FROM kept ORDER BY "createdAt" DESC, id DESC`,
    [bots],
  );
  await query(
    `INSERT INTO bot_memory_fact ("organizationId", "botId", content, scope)
     SELECT "organizationId", id, 'The relay test is flaky.', 'bot' FROM bot WHERE id = $1`,
    [bots[0]],
  );

  const about = await api.get('/api/v1/bot-memory/person/about');
  expect(about.status(), await about.text()).toBe(200);
  expect(await about.json()).toEqual({ about: '', updatedAt: null });

  const pages = await walk<{ id: string; scope: string }, { total: number }>(
    api,
    '/api/v1/bot-memory/person/facts',
    { limit: 20 },
  );
  expect(pages.map((page) => [page.data.length, page.meta.total])).toEqual([
    [20, 55],
    [20, 55],
    [15, 55],
  ]);
  expect(pages.flatMap((page) => page.data.map((row) => row.id))).toEqual(
    facts.map((row) => row.id),
  );

  for (const cursor of [forged('person-facts'), forged('scheduled'), 'not-a-cursor']) {
    const refused = await api.get('/api/v1/bot-memory/person/facts', { params: { cursor } });
    expect(refused.status(), await refused.text()).toBe(400);
  }
  const gone = await api.get('/api/v1/bot-memory/person');
  expect(gone.status()).toBe(404);
});
