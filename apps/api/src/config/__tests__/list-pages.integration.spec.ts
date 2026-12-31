import { type BotId, type OrganizationId, PAGINATION, type UserId } from '@oppenheimer/shared';
import { statementsOfRequest } from '../../__tests__/sent-statements.spec-support';
import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';

/**
 * Every list walked by key (`GET …/page`), over HTTP against a real Postgres,
 * for what only the whole path shows: the rows a person may read come back
 * once each, in one order, past every cut the whole list has or had (100 from
 * Better Auth and the approvals' history, 50 spent tokens), with rows that
 * share an instant or differ by a microsecond, while a row is written halfway
 * through the walk; and another person's never do.
 *
 * Each route's rows are written straight to its table, and read back for the
 * expectation with a statement of this file's own, never the repository's.
 */

/** Past the largest page and every historical cut. */
const ROWS = 130;
const PAGE = 60;

/** Row `g`'s instant: three share a minute, two of them the very microsecond. */
const AT = `timestamptz '2026-01-01 00:00:00.123456+00' - make_interval(mins => g / 3)
  - (g % 3 / 2) * interval '1 microsecond'`;

interface Person {
  id: UserId;
  email: string;
  sessionToken: string;
  organizationId: OrganizationId;
  /** A bot of theirs, for the lists that hang from one. */
  botId: BotId;
}

interface ListCase {
  path: (person: Person) => string;
  /** Writes rows `from` to `to` as `person`'s: `g` numbers them. */
  seed: (person: Person, from: number, to: number) => [sql: string, params: unknown[]][];
  /** The rows `person` may read, in the list's order, as `key`. */
  expected: (person: Person) => [sql: string, params: unknown[]];
  /** What names a row in the response; its `id` unless said. */
  key?: string;
  asAdmin?: boolean;
}

/** The turn each approval of rows `from` to `to` was asked in: `bot` is the SQL of row `g`'s bot. */
const turnsFor = (person: Person, bot: string, from: number, to: number): [string, unknown[]] => [
  `WITH chat AS (
     INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
     SELECT ${bot}, $1::uuid, ${bot}, 'console' FROM generate_series($2::int, $3::int) g ON CONFLICT DO NOTHING)
   INSERT INTO bot_turn (id, "organizationId", "botId", "conversationId", status, provider, model)
   SELECT md5($1 || 'turn' || ${bot} || g)::uuid, $1::uuid, ${bot}, ${bot}, 'completed', 'glm', 'glm-5'
     FROM generate_series($2::int, $3::int) g`,
  [person.organizationId, from, to],
];

/** One bot a row, for the lists that hold one row per bot. */
const botsFor = (person: Person, from: number, to: number): [string, unknown[]] => [
  `INSERT INTO bot (id, "organizationId", name, "createdByUserId")
   SELECT md5($1 || 'bot' || g)::uuid, $1::uuid, 'Bot ' || g, $2 FROM generate_series($3::int, $4::int) g`,
  [person.organizationId, person.id, from, to],
];

const LISTS: Record<string, ListCase> = {
  'inbox marks': {
    path: () => '/inbox/marks/page',
    key: 'itemKey',
    seed: ({ organizationId, id }, from, to) => [
      [
        `INSERT INTO inbox_mark ("organizationId", "userId", "itemKey", mark, "updatedAt")
         SELECT $1, $2, 'run:' || g, 'done', ${AT} FROM generate_series($3::int, $4::int) g`,
        [organizationId, id, from, to],
      ],
    ],
    expected: ({ organizationId, id }) => [
      `SELECT "itemKey" AS key FROM inbox_mark WHERE "organizationId" = $1 AND "userId" = $2
        ORDER BY "updatedAt" DESC, id DESC`,
      [organizationId, id],
    ],
  },
  'pending approvals': {
    path: () => '/bot-approvals/page',
    seed: (person, from, to) => [
      botsFor(person, from, to),
      turnsFor(person, `md5($1 || 'bot' || g)::uuid`, from, to),
      [
        `INSERT INTO bot_approval ("organizationId", "botId", "turnId", tool, summary, "createdAt")
         SELECT $1::uuid, md5($1 || 'bot' || g)::uuid,
                md5($1 || 'turn' || md5($1 || 'bot' || g)::uuid || g)::uuid, 'tool', 'card', ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [person.organizationId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM bot_approval WHERE "organizationId" = $1 AND status = 'pending'
        ORDER BY "createdAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  'approvals’ history': {
    path: () => '/bot-approvals/page?status=approved',
    seed: (person, from, to) => [
      turnsFor(person, `'${person.botId}'::uuid`, from, to),
      [
        `INSERT INTO bot_approval ("organizationId", "botId", "turnId", tool, summary, status, "decidedAt", "createdAt")
         SELECT $1::uuid, $2::uuid, md5($1 || 'turn' || $2 || g)::uuid, 'tool', 'card', 'approved', now(), ${AT}
           FROM generate_series($3::int, $4::int) g`,
        [person.organizationId, person.botId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM bot_approval WHERE "organizationId" = $1 AND status = 'approved'
        ORDER BY "createdAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  'bot notices': {
    path: () => '/bot-notices/page',
    seed: (person, from, to) => [
      botsFor(person, from + 1000, to + 1000),
      [
        `INSERT INTO bot_notice ("organizationId", "botId", text, "updatedAt")
         SELECT $1::uuid, md5($1 || 'bot' || (g + 1000))::uuid, 'line', ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [person.organizationId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM bot_notice WHERE "organizationId" = $1 ORDER BY "updatedAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  'bot memory': {
    path: ({ botId }) => `/bots/${botId}/memory/page`,
    // Every other fact is about the person, kept by another bot of theirs.
    seed: ({ organizationId, id, botId }, from, to) => [
      [
        `INSERT INTO bot (id, "organizationId", name, "createdByUserId")
         VALUES (md5($1 || 'sibling')::uuid, $1::uuid, 'Sibling', $2) ON CONFLICT DO NOTHING`,
        [organizationId, id],
      ],
      [
        `INSERT INTO bot_memory_fact ("organizationId", "botId", content, scope, "createdAt")
         SELECT $1::uuid, CASE WHEN g % 2 = 0 THEN $2::uuid ELSE md5($1 || 'sibling')::uuid END, 'fact ' || g,
                CASE WHEN g % 2 = 0 THEN 'bot' ELSE 'person' END, ${AT}
           FROM generate_series($3::int, $4::int) g`,
        [organizationId, botId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM bot_memory_fact WHERE "organizationId" = $1 ORDER BY "createdAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  // Against their dates, where a page read by them would come out.
  'bot memory, as placed': {
    path: ({ botId }) => `/bots/${botId}/memory/page?order=placed`,
    // Every other fact is about the person, kept by another bot of theirs.
    seed: ({ organizationId, id, botId }, from, to) => [
      [
        `INSERT INTO bot (id, "organizationId", name, "createdByUserId")
         VALUES (md5($1 || 'sibling')::uuid, $1::uuid, 'Sibling', $2) ON CONFLICT DO NOTHING`,
        [organizationId, id],
      ],
      [
        `INSERT INTO bot_memory_fact ("organizationId", "botId", content, scope, "createdAt", position)
         SELECT $1::uuid, CASE WHEN g % 2 = 0 THEN $2::uuid ELSE md5($1 || 'sibling')::uuid END, 'fact ' || g,
                CASE WHEN g % 2 = 0 THEN 'bot' ELSE 'person' END, ${AT}, g / 3 + 0.5
           FROM generate_series($3::int, $4::int) g`,
        [organizationId, botId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM bot_memory_fact WHERE "organizationId" = $1 ORDER BY position DESC, id DESC`,
      [organizationId],
    ],
  },
  'Slack apps': {
    path: () => '/slack/accounts/page',
    seed: (person, from, to) => [
      botsFor(person, from + 2000, to + 2000),
      [
        `INSERT INTO slack_account ("organizationId", "userId", "botId", "teamId", "teamName", "botUserId",
                                    "botName", "sealedBotToken", "sealedSigningSecret", "tokenHint", "createdAt")
         SELECT $1::uuid, $2, md5($1 || 'bot' || (g + 2000))::uuid, 'T' || left($1::text, 8), 'Acme', 'U' || g, 'bot', '\\x00', '\\x00', 'abcd', ${AT}
           FROM generate_series($3::int, $4::int) g`,
        [person.organizationId, person.id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM slack_account WHERE "userId" = $1 ORDER BY "createdAt", id`,
      [id],
    ],
  },
  'calendar events': {
    path: () => '/calendar/events/page?from=2026-03-01&to=2026-04-01',
    // Several on each day, the first of them all day, and two at every start.
    seed: ({ organizationId }, from, to) => [
      [
        `INSERT INTO calendar_event ("organizationId", title, date, "allDay", "startTime", "endTime")
         SELECT $1, 'event ' || g, date '2026-03-01' + g % 30, g % 7 = 0,
                CASE WHEN g % 7 <> 0 THEN lpad((g % 3 + 8)::text, 2, '0') || ':00' END,
                CASE WHEN g % 7 <> 0 THEN '20:00' END
           FROM generate_series($2::int, $3::int) g`,
        [organizationId, from, to],
      ],
      [
        `INSERT INTO calendar_event ("organizationId", title, date, "allDay") VALUES ($1, 'outside', '2026-05-01', true)`,
        [organizationId],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM calendar_event
        WHERE "organizationId" = $1 AND date BETWEEN '2026-03-01' AND '2026-04-01'
        ORDER BY date, "startTime" NULLS FIRST, id`,
      [organizationId],
    ],
  },
  'own sessions': {
    path: () => '/profile/sessions/page',
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO session (id, "userId", token, "expiresAt", "createdAt", delegated)
         SELECT gen_random_uuid(), $1, gen_random_uuid()::text, now() + interval '1 day', ${AT}, g % 10 = 0
           FROM generate_series($2::int, $3::int) g`,
        [id, from, Math.ceil(to * 1.2)],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM session WHERE "userId" = $1 AND NOT delegated AND "expiresAt" > now()
        ORDER BY "createdAt" DESC, id DESC`,
      [id],
    ],
  },
  'an account’s sessions': {
    path: ({ id }) => `/admin/users/${id}/sessions/page`,
    asAdmin: true,
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO session (id, "userId", token, "expiresAt", "createdAt")
         SELECT gen_random_uuid(), $1, gen_random_uuid()::text, now() + interval '1 day', ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM session WHERE "userId" = $1 AND "expiresAt" > now() ORDER BY "createdAt" DESC, id DESC`,
      [id],
    ],
  },
  'invitations to me': {
    path: () => '/invitations/page',
    seed: ({ email, id, organizationId }, from, to) => [
      [
        `INSERT INTO invitation (id, "organizationId", email, "inviterId", status, "expiresAt", "createdAt")
         SELECT gen_random_uuid(), $1, lower($2), $3, CASE WHEN g % 10 = 0 THEN 'canceled' ELSE 'pending' END,
                now() + interval '1 day', ${AT}
           FROM generate_series($4::int, $5::int) g`,
        [organizationId, email, id, from, Math.ceil(to * 1.2)],
      ],
    ],
    expected: ({ email }) => [
      `SELECT id AS key FROM invitation WHERE email = lower($1) AND status = 'pending' ORDER BY "createdAt" DESC, id DESC`,
      [email],
    ],
  },
  'an organization’s invitations': {
    path: ({ organizationId }) => `/organizations/${organizationId}/invitations/page`,
    seed: ({ id, organizationId }, from, to) => [
      [
        `INSERT INTO invitation (id, "organizationId", email, "inviterId", status, "expiresAt", "createdAt")
         SELECT gen_random_uuid(), $1, 'guest-' || g || '@example.com', $2, 'pending', now() + interval '1 day', ${AT}
           FROM generate_series($3::int, $4::int) g`,
        [organizationId, id, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM invitation WHERE "organizationId" = $1 AND status = 'pending' ORDER BY "createdAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  organizations: {
    path: () => '/organizations/page',
    seed: ({ id }, from, to) => [
      [
        `WITH made AS (
           INSERT INTO organization (id, name, slug, "createdAt")
           SELECT gen_random_uuid(), 'Org ' || g, $1 || '-' || g, ${AT} FROM generate_series($2::int, $3::int) g
           RETURNING id)
         INSERT INTO member (id, "organizationId", "userId", role) SELECT gen_random_uuid(), made.id, $1::uuid, 'member' FROM made`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT o.id AS key FROM organization o JOIN member m ON m."organizationId" = o.id
        WHERE m."userId" = $1 ORDER BY o."createdAt", o.id`,
      [id],
    ],
  },
  'my workspaces': {
    path: () => '/workspaces/mine/page',
    // A place in a team of an organization the person has left is not theirs.
    seed: ({ id, organizationId }, from, to) => [
      [
        `WITH made AS (
           INSERT INTO team (id, name, "organizationId", "createdAt")
           SELECT gen_random_uuid(), 'Mine ' || g, $2, ${AT} FROM generate_series($3::int, $4::int) g RETURNING id)
         INSERT INTO "teamMember" (id, "teamId", "userId") SELECT gen_random_uuid(), made.id, $1 FROM made`,
        [id, organizationId, from, to],
      ],
      [
        `WITH left_org AS (
           INSERT INTO organization (id, name, slug) VALUES (gen_random_uuid(), 'Left', gen_random_uuid()::text) RETURNING id),
         left_team AS (
           INSERT INTO team (id, name, "organizationId") SELECT gen_random_uuid(), 'Left', id FROM left_org RETURNING id)
         INSERT INTO "teamMember" (id, "teamId", "userId") SELECT gen_random_uuid(), id, $1 FROM left_team`,
        [id],
      ],
    ],
    expected: ({ id }) => [
      `SELECT t.id AS key FROM team t JOIN "teamMember" p ON p."teamId" = t.id
         JOIN member m ON m."organizationId" = t."organizationId" AND m."userId" = p."userId"
        WHERE p."userId" = $1 ORDER BY t."createdAt", t.id`,
      [id],
    ],
  },
  'an organization’s workspaces': {
    path: () => '/workspaces/page',
    seed: ({ organizationId }, from, to) => [
      [
        `INSERT INTO team (id, name, "organizationId", "createdAt")
         SELECT gen_random_uuid(), 'Team ' || g, $1, ${AT} FROM generate_series($2::int, $3::int) g`,
        [organizationId, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM team WHERE "organizationId" = $1 ORDER BY "createdAt", id`,
      [organizationId],
    ],
  },
  'API tokens': {
    path: () => '/tokens/page',
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO api_token (id, "userId", name, prefix, "tokenHash", scopes, "revokedAt", "createdAt")
         SELECT gen_random_uuid(), $1, 'token ' || g, 'opp_x', md5(random()::text) || md5(random()::text), '["bots:read"]',
                CASE WHEN g % 5 <> 0 THEN now() END, ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM api_token WHERE "userId" = $1 ORDER BY "createdAt" DESC, id DESC`,
      [id],
    ],
  },
  'flag segments': {
    path: () => '/feature-flags/segments/page',
    key: 'key',
    asAdmin: true,
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO feature_flag_segment (id, key, name)
         SELECT gen_random_uuid(), 'seg-' || g || '-' || left($1, 8), 'Segment' FROM generate_series($2::int, $3::int) g`,
        [id, from, to],
      ],
    ],
    expected: () => ['SELECT key FROM feature_flag_segment ORDER BY key, id', []],
  },
  'GitHub tokens': {
    path: () => '/github/tokens/page',
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO github_token ("userId", label, kind, "githubUserId", login, "tokenSealed", "checkedAt", "createdAt")
         SELECT $1, 'token ' || g, 'classic', 42, 'octo', '\\x00', now(), ${AT} FROM generate_series($2::int, $3::int) g`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM github_token WHERE "userId" = $1 ORDER BY "createdAt", id`,
      [id],
    ],
  },
  'GitHub installations': {
    path: () => '/installations/page',
    seed: ({ id, organizationId }, from, to) => [
      [
        `INSERT INTO github_installation ("organizationId", "githubInstallationId", "accountLogin", "accountType",
                                          "repositorySelection", "installedByUserId", "createdAt")
         SELECT $1::text::uuid, abs(hashtext($1::text))::bigint * 10000 + g, 'acme-' || g, 'Organization', 'all', $2, ${AT}
           FROM generate_series($3::int, $4::int) g`,
        [organizationId, id, from, to],
      ],
    ],
    expected: ({ organizationId }) => [
      `SELECT id AS key FROM github_installation WHERE "organizationId" = $1 AND "deletedAt" IS NULL
        ORDER BY "createdAt" DESC, id DESC`,
      [organizationId],
    ],
  },
  hosts: {
    path: () => '/hosts/page',
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO host ("ownerUserId", name, "publicKey", "publicKeyFingerprint", "unpairedAt", "createdAt")
         SELECT $1, 'host-' || g, 'key', md5(random()::text) || md5(random()::text),
                CASE WHEN g % 10 = 0 THEN now() END, ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [id, from, Math.ceil(to * 1.2)],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM host WHERE "ownerUserId" = $1 AND "unpairedAt" IS NULL ORDER BY "createdAt" DESC, id DESC`,
      [id],
    ],
  },
  'pairing tokens': {
    path: () => '/hosts/pairing/page',
    seed: ({ id }, from, to) => [
      [
        `INSERT INTO host_pairing_token ("ownerUserId", "intendedName", prefix, "tokenHash", "expiresAt", "createdAt")
         SELECT $1, 'laptop', 'opr_reg', md5(random()::text) || md5(random()::text), now() - interval '1 day', ${AT}
           FROM generate_series($2::int, $3::int) g`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT id AS key FROM host_pairing_token WHERE "ownerUserId" = $1 ORDER BY "createdAt" DESC, id DESC`,
      [id],
    ],
  },
  'a user’s roles': {
    path: ({ id }) => `/users/${id}/roles/page`,
    asAdmin: true,
    seed: ({ id }, from, to) => [
      [
        `WITH made AS (
           INSERT INTO role (id, name) SELECT gen_random_uuid(), 'r-' || g || '-' || left($1, 8)
             FROM generate_series($2::int, $3::int) g RETURNING id)
         INSERT INTO user_role ("userId", "roleId") SELECT $1::uuid, id FROM made`,
        [id, from, to],
      ],
    ],
    expected: ({ id }) => [
      `SELECT r.id AS key FROM role r JOIN user_role u ON u."roleId" = r.id
        WHERE u."userId" = $1 AND u."organizationId" IS NULL ORDER BY r.name, r.id`,
      [id],
    ],
  },
};

interface PageBody {
  data: Record<string, string>[];
  meta: { limit: number; nextCursor: string | null; total: number };
}

describe('Lists walked by key (integration)', () => {
  let api: CredentialApi;
  let me: Person;
  let stranger: Person;
  let admin: Person;
  const { call, signUp } = credentialFlows(() => api);

  const query = <T>([sql, params]: [string, unknown[]]): Promise<T[]> =>
    api.dataSource.query(sql, params);

  async function person(email: string): Promise<Person> {
    const user = await signUp(email);
    const [{ organizationId }] = await query<{ organizationId: OrganizationId }>([
      'SELECT "organizationId" FROM member WHERE "userId" = $1',
      [user.id],
    ]);
    const [bot] = await query<{ id: BotId }>([
      `INSERT INTO bot ("organizationId", name, "createdByUserId") VALUES ($1, 'Ava', $2) RETURNING id`,
      [organizationId, user.id],
    ]);
    return { ...user, organizationId, botId: bot.id };
  }

  async function seed(list: ListCase, owner: Person, from: number, to: number) {
    for (const statement of list.seed(owner, from, to)) await query(statement);
  }

  async function read(
    path: string,
    token: string,
    params: Record<string, string> = {},
    correlationId?: string,
  ) {
    const search = new URLSearchParams(params).toString();
    return call(`/api/v1${path}${path.includes('?') ? '&' : '?'}${search}`, {
      token,
      headers: correlationId ? { 'x-correlation-id': correlationId } : {},
    });
  }

  async function page(
    path: string,
    token: string,
    params: Record<string, string> = {},
    correlationId?: string,
  ) {
    const answer = await read(path, token, params, correlationId);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body as unknown as PageBody;
  }

  beforeAll(async () => {
    api = await startCredentialApi();
    me = await person('list-reader@example.com');
    stranger = await person('list-stranger@example.com');
    admin = await person('list-admin@example.com');
    await query([`UPDATE "user" SET role = 'admin' WHERE id = $1`, [admin.id]]);
    await api.app.get<SessionCachePort>(SESSION_CACHE).refreshUser(admin.id);
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  describe.each(Object.entries(LISTS))('%s', (_name, list) => {
    const key = list.key ?? 'id';
    const token = () => (list.asAdmin ? admin : me).sessionToken;

    it('comes back whole, once each and in order, while a row is written mid-walk', async () => {
      await seed(list, me, 1, ROWS);
      await seed(list, stranger, 1, 3);
      const before = (await query<{ key: string }>(list.expected(me))).map((row) => row.key);
      expect(before.length).toBeGreaterThanOrEqual(ROWS);

      const walked: string[] = [];
      const totals: number[] = [];
      let cursor: string | null = null;
      do {
        const params: Record<string, string> = { limit: String(PAGE) };
        if (cursor) params.cursor = cursor;
        const read: PageBody = await page(list.path(me), token(), params);
        walked.push(...read.data.map((row) => row[key]));
        totals.push(read.meta.total);
        cursor = read.meta.nextCursor;
        if (totals.length === 1) await seed(list, me, 5000, 5000);
      } while (cursor);

      const seen = new Set(before);
      expect(walked.filter((row) => seen.has(row))).toEqual(before);
      expect(new Set(walked).size).toBe(walked.length);
      const after = (await query<{ key: string }>(list.expected(me))).length;
      expect(after).toBeGreaterThan(before.length);
      expect(totals).toEqual([before.length, ...totals.slice(1).map(() => after)]);
    });

    it('asks the database as often for a wide page as for a narrow one', async () => {
      // The fewest over three reads: one that finds a cache cold asks for more.
      const statements = async (limit: number) => {
        const counts: number[] = [];
        for (let run = 0; run < 3; run += 1) {
          const correlationId = `page-of-${limit}-${run}`;
          counts.push(
            await statementsOfRequest(correlationId, () =>
              page(list.path(me), token(), { limit: String(limit) }, correlationId),
            ),
          );
        }
        return Math.min(...counts);
      };

      const narrow = await statements(2);
      expect(narrow).toBeGreaterThan(0);
      expect(await statements(PAGE)).toBe(narrow);
    });

    it('refuses a cursor it did not issue, and a page past the largest', async () => {
      const forged = Buffer.from(
        JSON.stringify({ s: 'another-list', k: '2026-01-01 00:00:00+00', i: me.id }),
      ).toString('base64url');

      expect((await read(list.path(me), token(), { cursor: 'nonsense' })).status).toBe(400);
      expect((await read(list.path(me), token(), { cursor: forged })).status).toBe(400);
      const tooWide = String(PAGINATION.MAX_LIMIT + 1);
      expect((await read(list.path(me), token(), { limit: tooWide })).status).toBe(400);
    });
  });

  // The predicates one route adds to its own list, which no walk above shows.
  describe('what a page leaves out', () => {
    const ids = (body: PageBody) => body.data.map((row) => row.id);

    // A platform administrator's rules allow every workspace and invitation, and
    // the arrays still refuse one who is not in the organization.
    it.each([
      ['workspaces', (id: string, tail: string) => `/workspaces${tail}?organizationId=${id}`],
      ['invitations', (id: string, tail: string) => `/organizations/${id}/invitations${tail}`],
    ])('is an organization’s %s, to an administrator who is not in it', async (_name, path) => {
      const array = await read(path(me.organizationId, ''), admin.sessionToken);
      const paged = await read(path(me.organizationId, '/page'), admin.sessionToken);

      expect([paged.status, paged.body?.code]).toEqual([403, 'ORG_003']);
      expect(array.status).toBe(403);
    });

    it('is every organization a pinned token was not given', async () => {
      const minted = await call('/api/v1/tokens', {
        method: 'POST',
        token: stranger.sessionToken,
        body: {
          name: 'pinned',
          scopes: ['organizations:read', 'workspaces:read'],
          organizationIds: [stranger.organizationId],
        },
      });
      expect(minted.status, JSON.stringify(minted.body)).toBe(201);
      const pinned = (minted.body as { token: string }).token;

      const whole = await page('/organizations/page', stranger.sessionToken);
      const narrowed = await page('/organizations/page', pinned);

      expect(whole.meta.total).toBeGreaterThan(1);
      expect(ids(narrowed)).toEqual([stranger.organizationId]);
      expect(narrowed.meta.total).toBe(1);
      // The person's other workspaces are in organizations the token does not name.
      const mine = await page('/workspaces/mine/page', pinned);
      expect(mine.data.every((row) => row.organizationId === stranger.organizationId)).toBe(true);
    });

    it('is an address nobody proved: its invitations are refused, not listed as none', async () => {
      const unproven = await signUp('list-unproven@example.com', { verified: false });

      const answer = await read('/invitations/page', unproven.sessionToken);

      expect(answer.status).toBe(403);
      expect(answer.body?.code).toBe('ORG_011');
    });

    it('is the tokens in the state not asked for, a page and a total each', async () => {
      const all = await page('/tokens/page', me.sessionToken);
      const usable = await page('/tokens/page?state=usable', me.sessionToken, { limit: '5' });
      const spent = await page('/tokens/page?state=spent', me.sessionToken, { limit: '5' });

      expect(usable.data.every((row) => row.revokedAt === null)).toBe(true);
      expect(spent.data.every((row) => row.revokedAt !== null)).toBe(true);
      expect(usable.meta.total).toBeGreaterThan(5);
      expect(usable.meta.total + spent.meta.total).toBe(all.meta.total);
    });

    it('is the unpaired hosts, until they are asked for', async () => {
      const paired = await page('/hosts/page', me.sessionToken);
      const every = await page('/hosts/page?include=unpaired', me.sessionToken);

      expect(every.meta.total).toBeGreaterThan(paired.meta.total);
    });

    // A uuid column holds ids of any version, seeded rows' fixed ones included; a
    // validator that wants an RFC version refuses this one with a 400.
    it('is every Slack app but the named bot’s, whatever version its id is', async () => {
      const botId = '11111111-1111-1111-1111-111111111111';
      await api.dataSource.query(
        `INSERT INTO bot (id, "organizationId", name, "createdByUserId") VALUES ($1, $2, 'Fixed id', $3)`,
        [botId, me.organizationId, me.id],
      );
      await api.dataSource.query(
        `INSERT INTO slack_account ("organizationId", "userId", "botId", "teamId", "teamName", "botUserId",
                                    "botName", "sealedBotToken", "sealedSigningSecret", "tokenHint")
         VALUES ($1, $2, $3, 'TFIXED', 'Acme', 'UFIXED', 'bot', '\\x00', '\\x00', 'abcd')`,
        [me.organizationId, me.id, botId],
      );

      const named = await page(`/slack/accounts/page?botId=${botId}`, me.sessionToken);
      const malformed = await read('/slack/accounts/page?botId=not-an-id', me.sessionToken);

      expect(named.data.map((row) => row.botId)).toEqual([botId]);
      expect(named.meta.total).toBe(1);
      expect(malformed.status).toBe(400);
    });

    it('is another person’s bot: its memory is not found', async () => {
      const answer = await read(`/bots/${me.botId}/memory/page`, stranger.sessionToken);

      expect(answer.status).toBe(404);
      expect(answer.body?.code).toBe('BOTS_001');
    });

    it('is a calendar wider than a read takes: refused, not cut short', async () => {
      const answer = await read(
        '/calendar/events/page?from=2026-01-01&to=2027-12-31',
        me.sessionToken,
      );

      expect([answer.status, answer.body?.code]).toEqual([400, 'CALENDAR_003']);
    });
  });
});
