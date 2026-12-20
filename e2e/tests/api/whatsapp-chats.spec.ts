import { type APIRequestContext, expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import { query } from '../../support/db';
import { jidOf, WhatsappRunner, whatsappNumber } from '../../support/whatsapp-runner';

/**
 * A number's chats, through the deployed API: the list answered every chat
 * whole, cut at the 1,000 most recent, and the console filtered and paged
 * them in the browser, so a chat past the thousandth could be neither seen
 * nor routed. The list now answers one filtered, counted page: here a number
 * with 1,100 chats is walked to its last page, each chat once, a search
 * takes `%` literally and folds accents, and a chat past the first thousand
 * is routed by its id and found under its bot.
 *
 * The chats are written to `whatsapp_message` directly: delivering 1,100
 * messages through the link proves the intake, which `whatsapp-answering`
 * does, and not the list.
 */

test.describe.configure({ mode: 'serial' });

interface Row {
  chatId: string;
  chatKind: 'direct' | 'group';
  chatName: string | null;
  grant: { botId: string | null } | null;
  isOwner: boolean;
}

interface ChatsPage {
  data: Row[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    facets: {
      tabCounts: { group: number; person: number };
      byCounts: {
        all: number;
        answered: number;
        none: number;
        default: number;
        bots: { botId: string; count: number }[];
      };
      count: number;
      answeredCount: number;
    };
  };
}

const SEEN = 1_100;
/** The `i`th seen chat: a person, newest first by `i`. */
const chatOf = (i: number) => `3460${String(i).padStart(7, '0')}@s.whatsapp.net`;

let api: APIRequestContext;
let runner: WhatsappRunner;
let accountId: string;
let botId: string;

async function chats(params: Record<string, string | number>): Promise<ChatsPage> {
  const answer = await api.get(`/api/v1/whatsapp/accounts/${accountId}/chats`, { params });
  expect(answer.status(), await answer.text()).toBe(200);
  return (await answer.json()) as ChatsPage;
}

test.beforeAll(async () => {
  test.setTimeout(150_000);
  ({ api } = await signedUpContext('wachats'));
  const created = await api.post('/api/v1/bots', { data: { name: 'Shop', provider: 'glm' } });
  expect(created.status(), await created.text()).toBe(201);
  botId = ((await created.json()) as { id: string }).id;
  runner = await WhatsappRunner.pair(api, `whatsapp-chats-${Date.now()}`);
  const linked = await api.post('/api/v1/whatsapp/accounts', {
    data: { hostId: runner.hostId, label: 'Spare' },
  });
  expect(linked.status(), await linked.text()).toBe(201);
  accountId = ((await linked.json()) as { id: string }).id;

  const [account] = await query<{ organizationId: string }>(
    `SELECT "organizationId" FROM whatsapp_account WHERE id = $1`,
    [accountId],
  );
  const names = Array.from({ length: SEEN }, (_, i) => `Person ${i}`);
  names[3] = '100% Real';
  names[4] = '100 Real';
  names[5] = 'José Álvarez';
  // Chat `i` last wrote `i` minutes before now: chat 0 is the newest.
  await query(
    `INSERT INTO whatsapp_message ("organizationId", "accountId", "externalId", "chatId", "chatKind",
                                   "chatName", "senderId", "fromMe", text, "sentAt")
     SELECT $1, $2, 'e2e-' || n, c, 'direct', name, c, false, 'hi', now() - (n || ' minutes')::interval
       FROM unnest($3::varchar[], $4::varchar[]) WITH ORDINALITY AS r(c, name, n)`,
    [account?.organizationId, accountId, names.map((_, i) => chatOf(i)), names],
  );
});

test.afterAll(async () => {
  runner?.close();
  await api?.dispose();
});

test('walks a number with more than 1,000 chats to its last page, each chat once, newest first', async () => {
  // Breaks if the list is cut again (at 1,000 or any number), if a page
  // repeats or skips a chat for want of a tie-break, or if the total is the
  // page's length rather than the list's.
  const seen: string[] = [];
  let page = 1;
  let first: ChatsPage | undefined;
  for (;;) {
    const answer = await chats({ tab: 'person', limit: 100, page });
    first ??= answer;
    seen.push(...answer.data.map((row) => row.chatId));
    if (page >= answer.meta.totalPages) break;
    page += 1;
  }
  expect(first?.meta).toMatchObject({ total: SEEN, limit: 100, totalPages: 11 });
  expect(first?.meta.facets).toMatchObject({ count: SEEN, tabCounts: { group: 0, person: SEEN } });
  expect(seen).toHaveLength(SEEN);
  expect(new Set(seen).size).toBe(SEEN);
  expect(seen).toEqual(Array.from({ length: SEEN }, (_, i) => chatOf(i)));
});

test('takes `%` in a search literally and finds an accented name whatever the case', async () => {
  // Breaks if the words reach `ILIKE` unescaped (`100%` would find
  // "100 Real" too) or the search stops folding case beyond ASCII.
  expect((await chats({ q: '100%' })).data.map((row) => row.chatName)).toEqual(['100% Real']);
  expect((await chats({ q: 'JOSÉ álv' })).data.map((row) => row.chatName)).toEqual([
    'José Álvarez',
  ]);
  // Breaks if a NUL in the query string reaches Postgres, which answers 500.
  expect((await chats({ q: '100%\u0000' })).data.map((row) => row.chatName)).toEqual(['100% Real']);
  const none = await chats({ q: 'nobody-here' });
  expect(none.meta).toMatchObject({ total: 0, facets: { count: SEEN } });
});

/** Confirm the reader's own number with the code the runner saw sent to it: routing waits on it. */
async function confirmOwner(ownerNumber: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const accounts = (await (await api.get('/api/v1/whatsapp/accounts')).json()) as {
          id: string;
          status: string;
        }[];
        return accounts.find((account) => account.id === accountId)?.status;
      },
      { message: 'number connected' },
    )
    .toBe('connected');
  const named = await api.post(`/api/v1/whatsapp/accounts/${accountId}/owner`, {
    data: { phone: ownerNumber },
  });
  expect(named.status(), await named.text()).toBe(202);
  const codeLine = await runner.waitForSend(jidOf(ownerNumber));
  const code = /\b(\d{6})\b/.exec(String(codeLine.text))?.[1] ?? '';
  const confirmed = await api.post(`/api/v1/whatsapp/accounts/${accountId}/owner/confirm`, {
    data: { code },
  });
  expect(confirmed.status(), await confirmed.text()).toBe(200);
}

test('routes a chat past the first thousand by its id, and lists it under its bot', async () => {
  // Breaks if routing reads the chat from a capped list (it was refused as
  // unknown past the thousandth), or if the counts are not read again. The
  // reader's own chat, which routing waits on, joins the list first, as
  // a row of the page the API counts.
  const ownerNumber = whatsappNumber();
  await confirmOwner(ownerNumber);
  const people = await chats({ tab: 'person', limit: 2 });
  expect(people.meta.total).toBe(SEEN + 1);
  expect(people.data.map((row) => row.isOwner)).toEqual([true, false]);

  const far = chatOf(SEEN - 1);
  const routed = await api.post(`/api/v1/whatsapp/accounts/${accountId}/routes`, {
    data: { chatIds: [far], route: 'bot', botId },
  });
  expect(routed.status(), await routed.text()).toBe(200);
  expect(((await routed.json()) as Row[]).map((row) => [row.chatId, row.grant?.botId])).toEqual([
    [far, botId],
  ]);

  const mine = await chats({ tab: 'person', by: botId });
  expect(mine.data.map((row) => row.chatId)).toEqual([far]);
  expect(mine.meta.facets.byCounts.bots).toEqual([{ botId, count: 1 }]);
  // No default bot: the reader's chat waits on one, neither answered nor no one's.
  expect(mine.meta.facets).toMatchObject({ count: SEEN + 1, answeredCount: 1 });
  expect(mine.meta.facets.byCounts).toMatchObject({ none: SEEN - 1, default: 1, answered: 1 });

  // Breaks if Add chats' page holds the bot's own chats and the reader's:
  // dropped in the browser, a first page full of them read "No chat
  // matches" while the chats it could take sat past it.
  const candidates = await chats({ tab: 'person', except: botId, limit: 100 });
  expect(candidates.meta.total).toBe(SEEN - 1);
  expect(candidates.data.some((row) => row.isOwner || row.chatId === far)).toBe(false);
  expect(candidates.data).toHaveLength(100);
});

test('refuses a page size past the API’s maximum', async () => {
  const answer = await api.get(`/api/v1/whatsapp/accounts/${accountId}/chats`, {
    params: { limit: 101 },
    failOnStatusCode: false,
  });
  expect(answer.status()).toBe(400);
});
