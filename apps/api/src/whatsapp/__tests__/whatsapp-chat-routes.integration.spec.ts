import { randomUUID } from 'node:crypto';
import { Duration, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_ACCOUNTS_MAX,
  type WhatsappChatsBy,
  type WhatsappChatTab,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { WhatsappAccountMapper } from '../database/whatsapp-account.mapper';
import { WhatsappAccountOrmEntity } from '../database/whatsapp-account.orm-entity';
import { WhatsappAccountRepository } from '../database/whatsapp-account.repository';
import { WhatsappChatGrantMapper } from '../database/whatsapp-chat-grant.mapper';
import { WhatsappChatGrantOrmEntity } from '../database/whatsapp-chat-grant.orm-entity';
import { WhatsappChatRouteRepository } from '../database/whatsapp-chat-route.repository';
import type { WhatsappChatListing } from '../database/whatsapp-chat-route.repository.port';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import {
  unroutableWhatsappNumbers,
  type WhatsappChatFacets,
  whatsappChatSearchWords,
} from '../domain/whatsapp-chat-route.policy';

/**
 * A number's chats as Settings lists them, merged, narrowed, counted and paged
 * in Postgres: past 1,000 chats seen the list stopped (`WHATSAPP_CHAT_ROUTES_MAX`)
 * and the console filtered, counted and paged whatever it was sent. Seeded with
 * 1,100 chats seen, reported ones and allowed ones, the list is walked page by
 * page and compared with a brute-force model of the same seed: every chat once,
 * in order; every filter's page and every count. Searches take `%` and `_`
 * literally and fold case the way Postgres does, `İ` and accents included.
 */
describe('whatsapp chats list (integration)', () => {
  let dataSource: DataSource;
  let routes: WhatsappChatRouteRepository;
  let listing: WhatsappChatListing;
  let model: ModelChat[];

  const OWNER = '5511987654321@s.whatsapp.net';
  /** The owner's number as WhatsApp keeps Brazil's older mobiles: the same person. */
  const OWNER_OLD_FORM = '551187654321@s.whatsapp.net';
  const NUMBER = '34611000000@s.whatsapp.net';
  const SEEN = 1_100;
  const base = Time.fromDate(new Date('2026-12-01T12:00:00Z'));
  const pad = (value: number, width: number) => String(value).padStart(width, '0');

  interface ModelChat {
    chatId: string;
    kind: 'direct' | 'group';
    name: string | null;
    section: number;
    lastAt: number;
    knownName: string | null;
    knownKind: 'direct' | 'group' | null;
    grantedAt: number;
    botId: BotId | null | undefined;
    isOwner: boolean;
  }

  let botA: BotId;
  let botB: BotId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [WhatsappAccountOrmEntity, WhatsappChatGrantOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
    routes = new WhatsappChatRouteRepository(
      dataSource.getRepository(WhatsappChatGrantOrmEntity),
      new WhatsappChatGrantMapper(),
    );

    const organizationId = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    const userId = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    const hostId = newId<HostId>();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    botA = newId();
    botB = newId();
    for (const [id, name] of [
      [botA, 'Juno'],
      [botB, 'Shop'],
    ]) {
      await dataSource.query(
        `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, $3)`,
        [id, organizationId, name],
      );
    }
    const account = WhatsappAccountEntity.link({ organizationId, userId, hostId, label: 'Spare' });
    await new WhatsappAccountRepository(
      dataSource.getRepository(WhatsappAccountOrmEntity),
      new WhatsappAccountMapper(),
      new OutboxService(dataSource),
    ).insert(account, WHATSAPP_ACCOUNTS_MAX);
    await dataSource.query(
      `UPDATE whatsapp_account SET phone = $2, "ownerPhone" = $3, "answeringBotId" = $4 WHERE id = $1`,
      [account.id, NUMBER, OWNER, botA],
    );
    listing = {
      organizationId,
      accountId: account.id,
      unroutable: unroutableWhatsappNumbers({ ownerPhone: OWNER, phone: NUMBER }),
      ownerChatId: OWNER,
      hasDefault: true,
    };

    // Chats seen: groups and people, in pairs that share their last time (the
    // id breaks the tie), some whose newest message has no name (an older one's
    // or the device's is shown), and the names searches are tried on.
    const special: [string, 'direct' | 'group', string][] = [
      ['34699000001@s.whatsapp.net', 'direct', 'Ángela Núñez'],
      ['34699000002@s.whatsapp.net', 'direct', 'İrem Yılmaz'],
      ['120363990000000001@g.us', 'group', '100% Real_Group'],
      ['120363990000000002@g.us', 'group', '100 Real Group'],
      ['34699000003@s.whatsapp.net', 'direct', 'axb'],
    ];
    const seen: {
      chatId: string;
      kind: 'direct' | 'group';
      newest: string | null;
      older: string | null;
      at: Time;
    }[] = [];
    for (let i = 0; i < SEEN; i++) {
      const group = i % 5 === 0;
      seen.push({
        chatId: group ? `120363${pad(i, 12)}@g.us` : `34600${pad(i, 6)}@s.whatsapp.net`,
        kind: group ? 'group' : 'direct',
        newest: i % 7 === 0 ? null : `Chat ${i}`,
        older: i % 3 === 0 ? `Old ${i}` : null,
        at: base.subtract(Duration.seconds(Math.floor(i / 2))),
      });
    }
    special.forEach(([chatId, kind, name], at) => {
      seen.push({
        chatId,
        kind,
        newest: name,
        older: null,
        at: base.subtract(Duration.seconds(SEEN + at)),
      });
    });
    // Not chats to route: the owner's own, in the form WhatsApp keeps, and the number's.
    seen.push({
      chatId: OWNER_OLD_FORM,
      kind: 'direct',
      newest: 'Me',
      older: null,
      at: base.add(Duration.seconds(5)),
    });
    seen.push({
      chatId: NUMBER,
      kind: 'direct',
      newest: 'Spare',
      older: null,
      at: base.add(Duration.seconds(6)),
    });

    const rows: [string, 'direct' | 'group', string | null, Date][] = [];
    for (const chat of seen) {
      rows.push([chat.chatId, chat.kind, chat.newest, chat.at.toDate()]);
      if (chat.older)
        rows.push([
          chat.chatId,
          chat.kind,
          chat.older,
          chat.at.subtract(Duration.hours(1)).toDate(),
        ]);
    }
    await dataSource.query(
      `INSERT INTO whatsapp_message ("organizationId", "accountId", "externalId", "chatId", "chatKind",
                                     "chatName", "senderId", "fromMe", text, "sentAt")
       SELECT $1, $2, 'm' || n, c, k, name, c, false, 'hi', at
         FROM unnest($3::varchar[], $4::varchar[], $5::varchar[], $6::timestamptz[])
              WITH ORDINALITY AS r(c, k, name, at, n)`,
      [
        organizationId,
        account.id,
        rows.map((row) => row[0]),
        rows.map((row) => row[1]),
        rows.map((row) => row[2]),
        rows.map((row) => row[3]),
      ],
    );

    // Reported by the device: some it also saw (with names for the unnamed
    // ones), groups and people it never wrote in, one with no name, and the
    // number's own chat in its device form, which is never listed.
    const known: [string, 'direct' | 'group', string | null][] = [];
    for (let k = 0; k < 20; k++)
      known.push([seen[k * 7]?.chatId as string, seen[k * 7]?.kind ?? 'direct', `Known seen ${k}`]);
    for (let k = 0; k < 25; k++)
      known.push([
        `120363100${pad(k, 9)}@g.us`,
        'group',
        k % 6 === 0 ? null : `Known group ${pad(25 - k, 2)}`,
      ]);
    for (let k = 0; k < 25; k++)
      known.push([
        `34700${pad(k, 6)}@s.whatsapp.net`,
        'direct',
        k % 8 === 0 ? null : `Known person ${pad(k % 5, 2)}`,
      ]);
    known.push(['34611000000:12@s.whatsapp.net', 'direct', 'Spare device']);
    await dataSource.query(
      `INSERT INTO whatsapp_known_chat ("organizationId", "accountId", "chatId", "chatKind", "chatName")
       SELECT $1, $2, c, k, n FROM unnest($3::varchar[], $4::varchar[], $5::varchar[]) AS r(c, k, n)`,
      [
        organizationId,
        account.id,
        known.map((k) => k[0]),
        known.map((k) => k[1]),
        known.map((k) => k[2]),
      ],
    );

    // Allowed: chats seen (by either bot, or the default), reported ones, and
    // chats that are neither, oldest grant first, two granted at once.
    const granted: [string, 'direct' | 'group', string | null, BotId | null, Date][] = [];
    for (let i = 0; i < SEEN; i += 11) {
      granted.push([
        seen[i]?.chatId as string,
        seen[i]?.kind ?? 'direct',
        null,
        i % 2 ? botA : null,
        base.toDate(),
      ]);
    }
    for (let i = 13; i < SEEN; i += 26) {
      if (i % 11 === 0) continue;
      granted.push([
        seen[i]?.chatId as string,
        seen[i]?.kind ?? 'direct',
        null,
        botB,
        base.toDate(),
      ]);
    }
    granted.push([known[22]?.[0] as string, 'group', 'Granted known', botB, base.toDate()]);
    granted.push([known[60]?.[0] as string, 'direct', 'Granted known person', null, base.toDate()]);
    for (let g = 0; g < 15; g++) {
      granted.push([
        `34800${pad(g, 6)}@s.whatsapp.net`,
        g % 4 === 0 ? 'group' : 'direct',
        g % 5 === 0 ? null : `Granted ${g}`,
        g % 3 === 0 ? botB : null,
        base.subtract(Duration.minutes(g === 7 ? 6 : g)).toDate(),
      ]);
    }
    await dataSource.query(
      `INSERT INTO whatsapp_chat_grant ("organizationId", "accountId", "chatId", "chatKind", "chatName", "botId", "createdAt")
       SELECT $1, $2, c, k, n, b, at
         FROM unnest($3::varchar[], $4::varchar[], $5::varchar[], $6::uuid[], $7::timestamptz[]) AS r(c, k, n, b, at)`,
      [
        organizationId,
        account.id,
        granted.map((g) => g[0]),
        granted.map((g) => g[1]),
        granted.map((g) => g[2]),
        granted.map((g) => g[3]),
        granted.map((g) => g[4]),
      ],
    );

    model = buildModel(seen, known, granted);
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  /** The list as the old policy built it in memory, from the same seed, with no cap. */
  function buildModel(
    seen: {
      chatId: string;
      kind: 'direct' | 'group';
      newest: string | null;
      older: string | null;
      at: Time;
    }[],
    known: [string, 'direct' | 'group', string | null][],
    granted: [string, 'direct' | 'group', string | null, BotId | null, Date][],
  ): ModelChat[] {
    const unroutable = new Set(['551187654321', '34611000000']);
    const digits = (chatId: string) => {
      const [user = '', server = ''] = chatId.split('@');
      return server === 's.whatsapp.net' ? (user.split(':')[0] ?? '') : chatId;
    };
    const knownOf = new Map(known.map(([chatId, kind, name]) => [chatId, { kind, name }]));
    const grantOf = new Map(
      granted.map(([chatId, kind, name, botId, at]) => [chatId, { kind, name, botId, at }]),
    );
    const chats: ModelChat[] = [
      {
        chatId: OWNER,
        kind: 'direct',
        name: null,
        section: 0,
        lastAt: 0,
        knownName: null,
        knownKind: null,
        grantedAt: 0,
        botId: undefined,
        isOwner: true,
      },
    ];
    const listed = new Set<string>();
    for (const chat of seen) {
      listed.add(chat.chatId);
      chats.push({
        chatId: chat.chatId,
        kind: chat.kind,
        name: chat.newest ?? chat.older ?? knownOf.get(chat.chatId)?.name ?? null,
        section: 1,
        lastAt: chat.at.toEpochMilliseconds(),
        knownName: null,
        knownKind: null,
        grantedAt: 0,
        botId: grantOf.has(chat.chatId) ? (grantOf.get(chat.chatId)?.botId ?? null) : undefined,
        isOwner: false,
      });
    }
    for (const [chatId, kind, name] of known) {
      if (listed.has(chatId)) continue;
      listed.add(chatId);
      const grant = grantOf.get(chatId);
      chats.push({
        chatId,
        kind,
        name: name ?? grant?.name ?? null,
        section: 2,
        lastAt: 0,
        knownName: name,
        knownKind: kind,
        grantedAt: 0,
        botId: grant ? grant.botId : undefined,
        isOwner: false,
      });
    }
    for (const [chatId, kind, name, botId, at] of granted) {
      if (listed.has(chatId)) continue;
      chats.push({
        chatId,
        kind,
        name,
        section: 3,
        lastAt: 0,
        knownName: null,
        knownKind: null,
        grantedAt: at.getTime(),
        botId,
        isOwner: false,
      });
    }
    const byText = (a: string | null, b: string | null) =>
      a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1;
    const byId = (a: ModelChat, b: ModelChat) =>
      a.chatId < b.chatId ? -1 : a.chatId > b.chatId ? 1 : 0;
    return chats
      .filter(
        (chat) => chat.isOwner || chat.kind === 'group' || !unroutable.has(digits(chat.chatId)),
      )
      .sort((a, b) => {
        if (a.section !== b.section) return a.section - b.section;
        if (a.section === 1 && a.lastAt !== b.lastAt) return b.lastAt - a.lastAt;
        if (a.section === 2) {
          if (a.knownKind !== b.knownKind) return a.knownKind === 'group' ? -1 : 1;
          const named = byText(a.knownName, b.knownName);
          if (named !== 0) return named;
        }
        if (a.section === 3 && a.grantedAt !== b.grantedAt) return a.grantedAt - b.grantedAt;
        return byId(a, b);
      });
  }

  const answerOf = (chat: ModelChat) =>
    chat.isOwner
      ? 'default'
      : chat.botId === undefined
        ? 'none'
        : chat.botId === null
          ? 'default'
          : 'bot';
  const answered = (chat: ModelChat) => answerOf(chat) !== 'none';
  const phoneOf = (chatId: string) => {
    const [user, server] = chatId.split('@');
    return server === 's.whatsapp.net' && user ? `+${user.split(':')[0]}` : '';
  };
  const holds = (chat: ModelChat, words: string[]) => {
    const text = `${chat.name ?? ''} ${phoneOf(chat.chatId)} ${chat.chatId}`.toLowerCase();
    return words.every((word) => text.includes(word.toLowerCase()));
  };
  const matchesBy = (chat: ModelChat, by: string) => {
    if (by === 'all') return true;
    if (by === 'answered') return answered(chat);
    if (by === 'none' || by === 'default') return answerOf(chat) === by;
    return answerOf(chat) === 'bot' && chat.botId === by;
  };
  const kindOf = (tab: WhatsappChatTab | undefined) =>
    tab === undefined ? null : tab === 'group' ? 'group' : 'direct';

  /** What the model says the list answers for one narrowing. */
  function expected(tab: WhatsappChatTab | undefined, by: string, q: string) {
    const words = whatsappChatSearchWords(q);
    const worded = model.filter((chat) => holds(chat, words));
    const tabbed = worded.filter((chat) => kindOf(tab) === null || chat.kind === kindOf(tab));
    const bots = new Map<BotId, number>();
    for (const chat of tabbed) {
      if (chat.botId && answerOf(chat) === 'bot')
        bots.set(chat.botId, (bots.get(chat.botId) ?? 0) + 1);
    }
    const facets: WhatsappChatFacets = {
      tabCounts: {
        group: worded.filter((chat) => chat.kind === 'group').length,
        person: worded.filter((chat) => chat.kind === 'direct').length,
      },
      byCounts: {
        all: tabbed.length,
        answered: tabbed.filter(answered).length,
        none: tabbed.filter((chat) => answerOf(chat) === 'none').length,
        default: tabbed.filter((chat) => answerOf(chat) === 'default').length,
        bots: [...bots]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([botId, count]) => ({ botId, count })),
      },
      count: model.length,
      answeredCount: model.filter(answered).length,
    };
    return { facets, shown: tabbed.filter((chat) => matchesBy(chat, by)) };
  }

  const page = (
    tab: WhatsappChatTab | undefined,
    by: WhatsappChatsBy,
    q: string,
    at: number,
    limit: number,
  ) =>
    routes.findPage(listing, {
      kind: kindOf(tab),
      by,
      words: whatsappChatSearchWords(q),
      except: null,
      page: at,
      limit,
    });

  // Breaks if the list is cut again (the 1,001st chat seen was unreachable),
  // a chat shows on two pages or none, or the order is not the one the list
  // promises: the owner, the chats seen newest first, the reported ones,
  // then the allowed ones.
  it('walks every chat of a number over 1,000 seen, each once, in the list’s order', async () => {
    expect(model.length).toBeGreaterThan(1_150);
    const walked: string[] = [];
    for (let at = 1; ; at++) {
      const answer = await page(undefined, 'all', '', at, 100);
      expect(answer.page).toBe(at);
      walked.push(...answer.rows.map((row) => row.chatId));
      if (at * 100 >= answer.total) break;
    }
    expect(walked).toEqual(model.map((chat) => chat.chatId));
    expect(new Set(walked).size).toBe(walked.length);
  });

  // Breaks if a seen chat with no name of its own loses the one an older
  // message or its device gave it, a reported one its grant's name, or a
  // chat's grant is read off another chat.
  it('names and answers each chat as the merged sources say', async () => {
    const answer = await page(undefined, 'all', '', 1, 100);
    const owner = answer.rows[0];
    expect([owner?.chatId, owner?.isOwner, owner?.grant]).toEqual([OWNER, true, null]);
    const all: Awaited<ReturnType<typeof page>>['rows'] = [];
    for (let at = 1; at <= 13; at++) all.push(...(await page(undefined, 'all', '', at, 100)).rows);
    const byId = new Map(all.map((row) => [row.chatId, row]));
    for (const chat of model) {
      const row = byId.get(chat.chatId);
      expect([chat.chatId, row?.chatName, row?.chatKind]).toEqual([
        chat.chatId,
        chat.name,
        chat.kind,
      ]);
      expect([chat.chatId, row?.grant?.botId]).toEqual([
        chat.chatId,
        chat.botId === undefined ? undefined : chat.botId,
      ]);
    }
  });

  // Breaks if a tab, a "who answers" or the words narrow differently from
  // what the list counts, a count leaves out what picking it would show, a
  // page past the end comes back empty, or `%` and `_` match as wildcards.
  it('agrees with a brute-force count of the same seed for every narrowing', async () => {
    const queries = [
      '',
      'chat 1',
      '100%',
      'real_group',
      'ÁNGELA núñez',
      'known',
      '+34600000',
      'g.us 12',
      'old 3',
    ];
    const bys: WhatsappChatsBy[] = ['all', 'answered', 'none', 'default', botA, botB, randomUUID()];
    for (const tab of [undefined, 'group', 'person'] as const) {
      for (const by of bys) {
        for (const q of queries) {
          const want = expected(tab, by, q);
          const second = await page(tab, by, q, 2, 10);
          const pages = Math.max(1, Math.ceil(want.shown.length / 10));
          const at = Math.min(2, pages);
          expect({
            tab,
            by,
            q,
            total: second.total,
            page: second.page,
            facets: second.facets,
          }).toEqual({
            tab,
            by,
            q,
            total: want.shown.length,
            page: at,
            facets: want.facets,
          });
          expect(second.rows.map((row) => row.chatId)).toEqual(
            want.shown.slice((at - 1) * 10, at * 10).map((chat) => chat.chatId),
          );
        }
      }
    }
    const past = await page('group', 'all', '', 999, 25);
    expect(past.page).toBe(Math.ceil(past.total / 25));
    expect(past.rows.length).toBeGreaterThan(0);
  });

  // Breaks if `%` or `_` in a search match any text (escaping lost): "100%"
  // found "100 Real Group", "a_b" found "axb".
  it('takes `%` and `_` in a search literally', async () => {
    const names = async (q: string) =>
      (await page(undefined, 'all', q, 1, 100)).rows.map((row) => row.chatName);
    expect(await names('100%')).toEqual(['100% Real_Group']);
    // As a wildcard `_` would also find "100 Real Group".
    expect(await names('l_g')).toEqual(['100% Real_Group']);
    expect(await names('a_b')).toEqual([]);
    expect(await names('axb')).toEqual(['axb']);
  });

  // Breaks if the search folds case only for ASCII: an accented name is not
  // found by its capitals, or the Turkish dotted capital `İ` is found neither
  // by `i` nor by itself.
  it('finds accented names and `İ` whatever the case', async () => {
    const names = async (q: string) =>
      (await page('person', 'all', q, 1, 100)).rows.map((row) => row.chatName);
    expect(await names('ángela')).toEqual(['Ángela Núñez']);
    expect(await names('ÁNGELA NÚÑEZ')).toEqual(['Ángela Núñez']);
    expect(await names('irem')).toEqual(['İrem Yılmaz']);
    expect(await names('İREM')).toEqual(['İrem Yılmaz']);
    expect(await names('yılmaz')).toEqual(['İrem Yılmaz']);
  });

  // Breaks if "answered" counts the default when the number has none, or the
  // owner's own chat (on the default) is counted answered with no default.
  it('counts the default as answering only while the number has one', async () => {
    const withDefault = await page(undefined, 'answered', '', 1, 1);
    const without = await routes.findPage(
      { ...listing, hasDefault: false },
      { kind: null, by: 'answered', words: [], except: null, page: 1, limit: 1 },
    );
    const bots = model.filter((chat) => answerOf(chat) === 'bot').length;
    expect(without.total).toBe(bots);
    expect(without.facets.answeredCount).toBe(bots);
    expect(withDefault.total).toBe(model.filter(answered).length);
  });

  // Breaks if a change of who answers has to read the whole list again, can
  // name the owner's own chat or the number's, or gets another chat's grant.
  it('reads the chats a change names by id, never the owner’s own or the number’s', async () => {
    const some = [model[700], model[5], model[model.length - 1]].map(
      (chat) => chat?.chatId as string,
    );
    const rows = await routes.findByIds(listing, [
      ...some,
      OWNER,
      OWNER_OLD_FORM,
      NUMBER,
      'nobody@g.us',
    ]);
    const order = new Map(model.map((chat, at) => [chat.chatId, at]));
    expect(rows.map((row) => row.chatId)).toEqual(
      [...some].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)),
    );
    for (const row of rows) {
      const chat = model.find((one) => one.chatId === row.chatId);
      expect(row.grant?.botId).toEqual(chat?.botId === undefined ? undefined : chat.botId);
      expect(row.isOwner).toBe(false);
    }
  });
});
