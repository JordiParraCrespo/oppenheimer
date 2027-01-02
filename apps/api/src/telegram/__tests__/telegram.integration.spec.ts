import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  TELEGRAM_ACCOUNTS_MAX,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { planOf, sentStatements } from '../../__tests__/sent-statements.spec-support';
import { answerAfterUncommitted } from '../../__tests__/uncommitted-write.spec-support';
import { TelegramAccountMapper } from '../database/telegram-account.mapper';
import { TelegramAccountOrmEntity } from '../database/telegram-account.orm-entity';
import { TelegramAccountRepository } from '../database/telegram-account.repository';
import { TelegramMessageMapper } from '../database/telegram-message.mapper';
import { TelegramMessageOrmEntity } from '../database/telegram-message.orm-entity';
import { TelegramMessageRepository } from '../database/telegram-message.repository';
import { TelegramSendClaimOrmEntity } from '../database/telegram-send-claim.orm-entity';
import { hashTelegramOwnerCode, TelegramAccountEntity } from '../domain/telegram-account.entity';
import type { TelegramMessageDraft } from '../domain/telegram-message.types';

/**
 * Telegram's two tables against a real Postgres, built by the migrations: a
 * Telegram bot is read only by its owner, even by a workspace-wide reader; a
 * host holds one; a message the host sends twice is one row, and a bot's send
 * recorded twice marks that row rather than adding a twin; chats list newest
 * first with their last message and the name last seen; search takes `%`
 * literally; retention deletes only what is old, in batches; the messages
 * go with their Telegram bot; an owner link records one owner however many
 * open it, and none once replaced; and whether the bot has written in a chat
 * lately reads only its own sends there.
 */
describe('telegram (integration)', () => {
  let dataSource: DataSource;
  let accounts: TelegramAccountRepository;
  let messages: TelegramMessageRepository;
  let organizationId: OrganizationId;
  let ana: UserId;
  let ben: UserId;
  let hostId: HostId;

  const scopeOf = (user: UserId, bypass = false): AccessScope => ({
    userId: user,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [TelegramAccountOrmEntity, TelegramMessageOrmEntity, TelegramSendClaimOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    accounts = new TelegramAccountRepository(
      dataSource.getRepository(TelegramAccountOrmEntity),
      new TelegramAccountMapper(),
    );
    messages = new TelegramMessageRepository(
      dataSource.getRepository(TelegramMessageOrmEntity),
      new TelegramMessageMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  async function insertHost(owner: string): Promise<HostId> {
    const id = newId<HostId>();
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [id, owner, randomUUID()],
    );
    return id;
  }

  beforeEach(async () => {
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    ana = await insertUser();
    ben = await insertUser();
    hostId = await insertHost(ana);
  });

  const telegramBot = (userId: UserId, host = hostId) =>
    TelegramAccountEntity.link({ organizationId, userId, hostId: host, label: 'Shop' });

  function message(
    account: TelegramAccountEntity,
    overrides: Partial<TelegramMessageDraft> = {},
  ): TelegramMessageDraft {
    return {
      accountId: account.id,
      organizationId: account.organizationId,
      externalId: String(Math.floor(Math.random() * 1e9)),
      chatId: '123456789',
      chatKind: 'direct',
      chatName: 'Marta',
      senderId: '123456789',
      senderName: 'Marta',
      senderUsername: 'martav',
      fromBot: false,
      text: 'Is the build green?',
      media: null,
      replyToId: null,
      sentAt: new Date(),
      sentByBotId: null,
      ...overrides,
    };
  }

  it('reads a Telegram bot only for its owner, a workspace-wide reader included', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);

    expect((await accounts.findOwnById(scopeOf(ana), mine.id)).isSome()).toBe(true);
    expect((await accounts.findOwnById(scopeOf(ben, true), mine.id)).isNone()).toBe(true);
    expect(await accounts.findAllOwn(scopeOf(ben, true))).toEqual([]);
    expect((await accounts.findByHostForSystem(hostId)).unwrap().id).toBe(mine.id);
  });

  it('holds one Telegram bot per host', async () => {
    const landed = await Promise.all(
      [telegramBot(ana), telegramBot(ben)].map((one) =>
        accounts.insert(one, TELEGRAM_ACCOUNTS_MAX),
      ),
    );
    expect([...landed].sort()).toEqual(['inserted', 'taken']);
    const holder = landed[0] === 'inserted' ? ana : ben;
    expect((await accounts.findByHostForSystem(hostId)).unwrap().userId).toBe(holder);
  });

  // What breaks this: a person's bots counted before one is added, so several
  // added at once all find room.
  it('adds a person’s bots one at a time, so those added at once never pass the limit', async () => {
    const hosts = await Promise.all(Array.from({ length: 5 }, () => insertHost(ana)));
    const outcomes = await Promise.all(
      hosts.map((host) => accounts.insert(telegramBot(ana, host), 2)),
    );
    expect(outcomes.filter((outcome) => outcome === 'inserted')).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome === 'limit_reached')).toHaveLength(3);
    expect(await accounts.findAllOwn(scopeOf(ana))).toHaveLength(2);
    // A full person takes no room from anyone else.
    expect(await accounts.insert(telegramBot(ben), 2)).toBe('inserted');
    // Nor do those of one workspace take room in another.
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Other', $2)`,
      [organizationId, `other-${organizationId.slice(0, 8)}`],
    );
    expect(await accounts.insert(telegramBot(ana, await insertHost(ana)), 1)).toBe('inserted');
  });

  // What breaks this: the host's index refusing the later of two people with a
  // server error, because neither saw the other's row before writing.
  it('says a host is taken when someone else’s lands between the look and the write', async () => {
    const outcome = await answerAfterUncommitted(
      dataSource,
      (manager) =>
        manager
          .getRepository(TelegramAccountOrmEntity)
          .insert(new TelegramAccountMapper().toPersistence(telegramBot(ben))),
      () => accounts.insert(telegramBot(ana), TELEGRAM_ACCOUNTS_MAX),
    );
    expect(outcome).toBe('taken');
  });

  // What breaks this: the second of two first connects on one host refused for
  // the place the first took.
  it('says a host is taken before that the person holds as many as they may', async () => {
    await accounts.insert(telegramBot(ana), 1);
    expect(await accounts.insert(telegramBot(ana), 1)).toBe('taken');
    expect(await accounts.insert(telegramBot(ben), 1)).toBe('taken');
  });

  it('keeps the host’s report across a save', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    mine.report(
      {
        state: 'connected',
        botId: '7012345678',
        username: 'shop_helper_bot',
        name: 'Shop helper',
      },
      new Date(),
    );
    await accounts.save(mine);
    expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap()).toMatchObject({
      status: 'connected',
      botId: '7012345678',
      username: 'shop_helper_bot',
      displayName: 'Shop helper',
    });
  });

  // What breaks this: a report, or a new token, writing back what it only read of
  // the other: the label just typed, or the bot's name just learned.
  it('keeps the label of a reconnect and the name of a report that land at once', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const read = async () => (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    const [reporting, reconnecting] = [await read(), await read()];

    reconnecting.reconnect('Support', new Date());
    await accounts.saveReconnect(reconnecting);
    reporting.report(
      { state: 'connected', botId: '7012345678', username: 'shop_helper_bot' },
      new Date(),
    );
    await accounts.save(reporting);
    expect(await read()).toMatchObject({ label: 'Support', status: 'connected' });

    reconnecting.reconnect('Sales', new Date());
    await accounts.saveReconnect(reconnecting);
    expect(await read()).toMatchObject({
      label: 'Sales',
      status: 'connecting',
      botId: '7012345678',
      username: 'shop_helper_bot',
    });
  });

  // What breaks this: the first message after a /new answered in the old
  // conversation because the two came in one batch and were delivered out of order.
  it('tells each owner message the last /new of its chat at or before it, the batch included', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const owner = '123456789';
    const told: Record<string, string> = {};
    const owed = {
      ownerTelegramId: owner,
      eventFor: (draft: TelegramMessageDraft) => (lastNewId: string) => {
        told[draft.externalId] = lastNewId;
        return null;
      },
    };
    await messages.insertMany(
      [
        message(mine, { externalId: '5', text: 'Hi' }),
        message(mine, { externalId: '8', text: '/new' }),
        message(mine, { externalId: '9', text: 'Fresh start' }),
        message(mine, { externalId: '10', text: '/new', senderId: '555' }),
        message(mine, { externalId: '11', text: 'Still fresh' }),
        message(mine, { externalId: '12', text: '/NEW@shop_bot please' }),
        message(mine, { externalId: '13', text: 'After a /new with a word' }),
      ],
      owed,
    );
    // The same /new the inbound policy reads: any case, an @bot and one word after it.
    expect(told).toEqual({
      '5': '0',
      '8': '8',
      '9': '8',
      '10': '8',
      '11': '8',
      '12': '12',
      '13': '12',
    });
  });

  // What breaks this: the day's sends counted before a send is written down, so
  // sends made at once are each counted without the others and all go.
  it('lets no more sends through at once than the day has left', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const since = systemClock.now().subtract(Duration.minutes(1)).toDate();

    const claims = await Promise.all(
      Array.from({ length: 8 }, () => messages.claimBotSend(ref, since, 3)),
    );

    expect(claims.filter((claim) => claim.outcome === 'claimed')).toHaveLength(3);
    expect(await messages.claimBotSend(ref, since, 3)).toEqual({
      outcome: 'over_cap',
      sentInWindow: 3,
    });
  });

  // What breaks this: a send counted twice once it went, a refused one that keeps
  // its place, or one nobody answered for that holds it past the day.
  it('counts a send once, gives a refused one’s place back, and forgets a claim past the window', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const botId = newId<BotId>();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
      [botId, organizationId],
    );
    const since = systemClock.now().subtract(Duration.minutes(1)).toDate();
    const claimed = async () => {
      const claim = await messages.claimBotSend(ref, since, 2);
      if (claim.outcome !== 'claimed') throw new Error('no place left');
      return claim.claimId;
    };

    await messages.recordBotSend(
      message(mine, { externalId: '71', fromBot: true, sentByBotId: botId, sentAt: new Date() }),
      await claimed(),
    );
    await messages.releaseBotSend(ref, await claimed());
    const unanswered = await claimed();
    expect(await messages.claimBotSend(ref, since, 2)).toEqual({
      outcome: 'over_cap',
      sentInWindow: 2,
    });

    await dataSource.query(
      `UPDATE telegram_send_claim SET "createdAt" = now() - interval '2 minutes' WHERE id = $1`,
      [unanswered],
    );
    await claimed();
    expect(
      await dataSource.query(`SELECT id FROM telegram_send_claim WHERE id = $1`, [unanswered]),
    ).toEqual([]);
  });

  it('stores a message the host sends twice once, and marks a bot’s send recorded twice once', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const botId = newId<BotId>();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
      [botId, organizationId],
    );
    const once = message(mine, { externalId: '41' });
    await messages.insertMany([once]);
    await messages.insertMany([once]);
    const sent = message(mine, { externalId: '42', fromBot: true, sentByBotId: botId });
    await messages.recordBotSend(sent);
    await messages.recordBotSend(sent);

    const kept = await messages.findInChat(ref, once.chatId, 10, null);
    expect(kept).toHaveLength(2);
    expect(
      await messages.claimBotSend(ref, systemClock.now().subtract(Duration.minutes(1)).toDate(), 1),
    ).toEqual({
      outcome: 'over_cap',
      sentInWindow: 1,
    });
  });

  it('lists chats newest first with their last message and the name last seen', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const now = systemClock.now();
    await messages.insertMany([
      message(mine, {
        chatName: 'Marta R',
        sentAt: now.subtract(Duration.seconds(3)).toDate(),
        text: 'first',
      }),
      message(mine, {
        chatName: null,
        sentAt: now.subtract(Duration.seconds(1)).toDate(),
        text: 'latest from Marta',
      }),
      message(mine, {
        chatId: '-1001234567890',
        chatKind: 'group',
        chatName: 'Shop team',
        sentAt: now.subtract(Duration.seconds(2)).toDate(),
      }),
    ]);

    const chats = await messages.findChats(ref, 10);

    expect(chats.map((chat) => [chat.chatId, chat.chatName, chat.messageCount])).toEqual([
      ['123456789', 'Marta R', 2],
      ['-1001234567890', 'Shop team', 1],
    ]);
    expect(chats[0]?.last.text).toBe('latest from Marta');
  });

  it('keeps a direct chat’s @username once the bot has answered last, and gives a group none', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const botId = newId<BotId>();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
      [botId, organizationId],
    );
    const now = systemClock.now();
    await messages.insertMany([
      message(mine, { sentAt: now.subtract(Duration.seconds(3)).toDate() }),
      message(mine, {
        chatId: '-1001234567890',
        chatKind: 'group',
        chatName: 'Shop team',
        sentAt: now.subtract(Duration.seconds(2)).toDate(),
      }),
    ]);
    await messages.recordBotSend(
      message(mine, {
        externalId: '99',
        fromBot: true,
        senderId: '7012345678',
        senderUsername: 'shop_helper_bot',
        sentAt: now.subtract(Duration.seconds(1)).toDate(),
        sentByBotId: botId,
      }),
    );

    const chats = await messages.findChats(ref, 10);

    expect(chats.map((chat) => [chat.chatId, chat.handle, chat.last.fromBot])).toEqual([
      ['123456789', 'martav', true],
      ['-1001234567890', null, false],
    ]);
  });

  it('finds a chat by its exact id, whichever chats were active since, and no other account’s', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const now = systemClock.now();
    await messages.insertMany([
      message(mine, {
        chatId: '111',
        chatName: 'Old',
        sentAt: now.subtract(Duration.minutes(1)).toDate(),
      }),
      message(mine, {
        chatId: '222',
        chatName: 'New',
        sentAt: now.subtract(Duration.seconds(1)).toDate(),
      }),
    ]);

    expect((await messages.findChats(ref, 1)).map((chat) => chat.chatId)).toEqual(['222']);
    expect((await messages.findChat(ref, '111')).unwrap()).toMatchObject({
      chatId: '111',
      chatName: 'Old',
      messageCount: 1,
    });
    expect((await messages.findChat(ref, '333')).isNone()).toBe(true);
    expect(
      (await messages.findChat({ organizationId, accountId: randomUUID() }, '111')).isNone(),
    ).toBe(true);
  });

  it('searches text ignoring case, taking % literally', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    await messages.insertMany([
      message(mine, { text: 'The invoice is 100% paid' }),
      message(mine, { text: 'Lunch?' }),
    ]);
    expect((await messages.search(ref, 'INVOICE', 10)).map((found) => found.text)).toEqual([
      'The invoice is 100% paid',
    ]);
    expect(await messages.search(ref, '%', 10)).toHaveLength(1);
  });

  it('deletes only old messages, a batch at a time, and every message with its Telegram bot', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const old = new Date('2026-01-01T00:00:00Z');
    await messages.insertMany([
      message(mine, { sentAt: old }),
      message(mine, { sentAt: old }),
      message(mine, { sentAt: old }),
      message(mine),
    ]);

    expect(await messages.pruneBefore(ref, new Date('2026-06-01T00:00:00Z'), 2)).toBe(2);
    expect(await messages.pruneBefore(ref, new Date('2026-06-01T00:00:00Z'), 2)).toBe(1);
    expect(await messages.findInChat(ref, '123456789', 10, null)).toHaveLength(1);

    await messages.insertMany([
      message(mine, {
        sentAt: systemClock.now().subtract(Duration.seconds(3)).toDate(),
        text: 'older',
      }),
      message(mine, {
        sentAt: systemClock.now().subtract(Duration.seconds(2)).toDate(),
        text: 'newer',
      }),
    ]);
    expect(await messages.pruneBeyond(ref, 2, 500)).toBe(1);
    expect(
      (await messages.findInChat(ref, '123456789', 10, null)).map((kept) => kept.text),
    ).not.toContain('older');

    await accounts.delete(mine);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM telegram_message WHERE "accountId" = $1`,
      [mine.id],
    );
    expect(count).toBe(0);
  });

  // Telegram dates a message to the second, so many share an instant. What breaks this:
  // an ORDER BY that stops at `sentAt`, which leaves the plan and the order the
  // rows were stored in to say which message is kept and which chat is listed.
  // Each case stores the same rows both ways round.
  describe.each(['lowest id first', 'highest id first'])(
    'messages of one instant, stored %s',
    (stored) => {
      const instant = new Date('2026-06-01T12:00:00Z');

      /** `count` ids in ascending order, told apart from every other test's. */
      function idsOf(count: number): string[] {
        const prefix = randomUUID().slice(0, 24);
        return Array.from({ length: count }, (_, n) => `${prefix}${String(n).padStart(12, '0')}`);
      }

      /** Stores one row per override, its id the next in order; answers the ids. */
      async function store(
        account: TelegramAccountEntity,
        overrides: Partial<TelegramMessageDraft>[],
      ): Promise<string[]> {
        const ids = idsOf(overrides.length);
        const mapper = new TelegramMessageMapper();
        const rows = overrides.map((override, n) => ({
          ...mapper.toPersistence(message(account, { sentAt: instant, ...override })),
          id: ids[n],
        }));
        if (stored === 'highest id first') rows.reverse();
        await dataSource.getRepository(TelegramMessageOrmEntity).insert(rows);
        return ids;
      }

      async function keptOf(accountId: string): Promise<string[]> {
        const rows: { id: string }[] = await dataSource.query(
          `SELECT id FROM telegram_message WHERE "accountId" = $1 ORDER BY id`,
          [accountId],
        );
        return rows.map((row) => row.id);
      }

      async function twoAccounts() {
        const mine = telegramBot(ana);
        const other = telegramBot(ana, await insertHost(ana));
        await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
        await accounts.insert(other, TELEGRAM_ACCOUNTS_MAX);
        return { mine, other, ref: { organizationId, accountId: mine.id } };
      }

      /** The same Telegram bot, asked for from a workspace that does not hold it. */
      const elsewhere = (ref: { accountId: string }) => ({
        ...ref,
        organizationId: newId<OrganizationId>(),
      });

      it('keeps the highest ids past the cap, a batch at a time, in that account alone', async () => {
        const { mine, other, ref } = await twoAccounts();
        const ids = await store(
          mine,
          Array.from({ length: 12 }, () => ({})),
        );
        const others = await store(
          other,
          Array.from({ length: 12 }, () => ({})),
        );
        const newest = ids.slice(-5);

        expect(await messages.pruneBeyond(elsewhere(ref), 5, 3)).toBe(0);
        expect(await keptOf(mine.id)).toEqual(ids);

        const deleted: number[] = [];
        const sent = await sentStatements(async () => {
          deleted.push(await messages.pruneBeyond(ref, 5, 3));
        });
        expect(sent).toHaveLength(2);
        expect(await planOf(dataSource, sent[1])).toContain('IDX_telegram_message_account_sent');
        expect(await keptOf(mine.id)).toEqual(expect.arrayContaining(newest));
        for (let batch = 0; batch < 3; batch++) deleted.push(await messages.pruneBeyond(ref, 5, 3));

        expect(deleted).toEqual([3, 3, 1, 0]);
        expect(await keptOf(mine.id)).toEqual(newest);
        expect(await keptOf(other.id)).toEqual(others);
      });

      it('deletes what is too old from the lowest id up, a batch at a time, in that account alone', async () => {
        const { mine, other, ref } = await twoAccounts();
        const ids = await store(
          mine,
          Array.from({ length: 7 }, () => ({})),
        );
        const others = await store(
          other,
          Array.from({ length: 7 }, () => ({})),
        );
        const after = Time.fromDate(instant).add(Duration.milliseconds(1)).toDate();

        expect(await messages.pruneBefore(ref, instant, 3)).toBe(0);
        expect(await messages.pruneBefore(elsewhere(ref), after, 3)).toBe(0);
        const sent = await sentStatements(async () => {
          expect(await messages.pruneBefore(ref, after, 3)).toBe(3);
        });
        expect(sent).toHaveLength(1);
        expect(await planOf(dataSource, sent[0])).toContain('IDX_telegram_message_account_sent');
        expect(await keptOf(mine.id)).toEqual(ids.slice(3));
        expect(await messages.pruneBefore(ref, after, 3)).toBe(3);
        expect(await keptOf(mine.id)).toEqual(ids.slice(6));
        expect(await messages.pruneBefore(ref, after, 3)).toBe(1);
        expect(await keptOf(other.id)).toEqual(others);
      });

      it('lists the chats of the highest last ids, the same on every read, in that account alone', async () => {
        const { mine, other, ref } = await twoAccounts();
        const chatOf = (n: number) => String(500 - n);
        const ids = await store(
          mine,
          Array.from({ length: 9 }, (_, n) => ({ chatId: chatOf(n) })),
        );
        await store(other, [{ chatId: chatOf(100) }]);

        const read = async (limit: number) =>
          (await messages.findChats(ref, limit)).map((chat) => [chat.chatId, chat.last.id]);
        const newestFirst = ids.map((id, n) => [chatOf(n), id]).reverse();

        const sent = await sentStatements(async () => {
          expect(await read(4)).toEqual(newestFirst.slice(0, 4));
        });
        expect(sent).toHaveLength(1);
        expect(await read(4)).toEqual(newestFirst.slice(0, 4));
        expect(await read(9)).toEqual(newestFirst);
        expect(await messages.findChats(elsewhere(ref), 9)).toEqual([]);
      });

      it('takes a chat’s last message and its name and @username from the highest id that has one', async () => {
        const { mine, ref } = await twoAccounts();
        const chatId = '700';
        const ids = await store(mine, [
          { chatId, senderId: chatId, senderUsername: 'older_handle', chatName: 'Older name' },
          { chatId, senderId: chatId, senderUsername: 'newer_handle', chatName: 'Newer name' },
          { chatId, senderId: chatId, senderUsername: null, chatName: null, text: 'last' },
        ]);
        const expected = {
          chatName: 'Newer name',
          handle: 'newer_handle',
          messageCount: 3,
          last: { id: ids[2], text: 'last' },
        };

        expect(await messages.findChats(ref, 10)).toMatchObject([expected]);
        const one = await sentStatements(async () => {
          expect((await messages.findChat(ref, chatId)).unwrap()).toMatchObject(expected);
        });
        expect(one).toHaveLength(1);
        expect((await messages.findChat(elsewhere(ref), chatId)).isNone()).toBe(true);
      });
    },
  );

  async function ownerRow(id: string) {
    const [row]: {
      ownerTelegramId: string | null;
      ownerLinkCodeHash: string | null;
      ownerLinkExpiresAt: Date | null;
    }[] = await dataSource.query(
      `SELECT "ownerTelegramId", "ownerLinkCodeHash", "ownerLinkExpiresAt" FROM telegram_account WHERE id = $1`,
      [id],
    );
    return row;
  }

  // What breaks this: the conditional UPDATE losing its ownerLinkCodeHash
  // predicate, so a leaked or forwarded link makes a second person the owner.
  it('records one owner from a link opened twice in a row, and clears the link', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const { code } = mine.openOwnerLink(new Date());
    await accounts.saveOwnerLink(mine);
    const used = hashTelegramOwnerCode(code);

    const first = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    // A copy loaded before the first claim landed, opened by someone else.
    const second = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    expect(first.claimOwner(code, '111', new Date())).toBe(true);
    expect(await accounts.saveOwner(first, used)).toBe(true);
    expect(second.claimOwner(code, '222', new Date())).toBe(true);
    expect(await accounts.saveOwner(second, used)).toBe(false);
    // The same claim sent again is used up too.
    expect(await accounts.saveOwner(first, used)).toBe(false);

    expect(await ownerRow(mine.id)).toEqual({
      ownerTelegramId: '111',
      ownerLinkCodeHash: null,
      ownerLinkExpiresAt: null,
    });
  });

  // What breaks this: a replaced link still working, so the link the owner
  // thought they had withdrawn (sent to the wrong chat) can still be claimed.
  it('takes no owner from a link replaced by a new one, and the new link still works', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const old = mine.openOwnerLink(new Date());
    await accounts.saveOwnerLink(mine);
    const loadedWithOld = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    const fresh = mine.openOwnerLink(new Date());
    await accounts.saveOwnerLink(mine);

    expect(loadedWithOld.claimOwner(old.code, '666', new Date())).toBe(true);
    expect(await accounts.saveOwner(loadedWithOld, hashTelegramOwnerCode(old.code))).toBe(false);
    expect(await ownerRow(mine.id)).toMatchObject({
      ownerTelegramId: null,
      ownerLinkCodeHash: hashTelegramOwnerCode(fresh.code),
    });

    const current = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    expect(current.claimOwner(fresh.code, '111', new Date())).toBe(true);
    expect(await accounts.saveOwner(current, hashTelegramOwnerCode(fresh.code))).toBe(true);
    expect((await ownerRow(mine.id))?.ownerTelegramId).toBe('111');
  });

  // What breaks this: a stranger told 'This bot only talks to its owner.' on
  // every message (spam that gets the bot reported), never again once they
  // have written themselves, or one chat's reply silencing another chat.
  it('says the bot wrote in a chat lately only for its own send there, in that account, since the time asked', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const otherHost = await insertHost(ben);
    const theirs = telegramBot(ben, otherHost);
    await accounts.insert(theirs, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const now = systemClock.now();
    const since = now.subtract(Duration.days(1)).toDate();
    const stranger = '555000111';
    // Asked of both chats at once, as a batch from two strangers asks.
    const wroteIn = async (account: typeof ref, chatId: string) =>
      (await messages.chatsWrittenInSince(account, [stranger, '999'], since)).has(chatId);

    // The stranger's own messages count for nothing.
    await messages.insertMany([
      message(mine, {
        chatId: stranger,
        senderId: stranger,
        sentAt: now.subtract(Duration.minutes(1)).toDate(),
      }),
    ]);
    expect(await wroteIn(ref, stranger)).toBe(false);

    // The bot's line 25 hours ago is past the window.
    await messages.recordBotSend(
      message(mine, {
        chatId: stranger,
        fromBot: true,
        sentAt: now.subtract(Duration.hours(25)).toDate(),
      }),
    );
    expect(await wroteIn(ref, stranger)).toBe(false);

    // A send in another chat, or another account's send in this chat id, is not this chat's.
    await messages.recordBotSend(
      message(mine, {
        chatId: '999',
        fromBot: true,
        sentAt: now.subtract(Duration.seconds(1)).toDate(),
      }),
    );
    await messages.recordBotSend(
      message(theirs, {
        chatId: stranger,
        fromBot: true,
        sentAt: now.subtract(Duration.seconds(1)).toDate(),
      }),
    );
    expect(await wroteIn(ref, stranger)).toBe(false);

    // Exactly at `since` counts.
    await messages.recordBotSend(message(mine, { chatId: stranger, fromBot: true, sentAt: since }));
    expect(await wroteIn(ref, stranger)).toBe(true);
    expect(await wroteIn(ref, '999')).toBe(true);
    expect(await wroteIn({ organizationId, accountId: theirs.id }, '999')).toBe(false);
    expect(await wroteIn({ organizationId: newId(), accountId: mine.id }, '999')).toBe(false);
  });

  // What breaks this: a reply that quotes a message of another chat, or of
  // another account, with the same number; or no reference reading every message.
  it('reads the messages quoted by their chat and id together, in that account alone', async () => {
    const mine = telegramBot(ana);
    await accounts.insert(mine, TELEGRAM_ACCOUNTS_MAX);
    const theirs = telegramBot(ben, await insertHost(ben));
    await accounts.insert(theirs, TELEGRAM_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    await messages.insertMany([
      message(mine, { chatId: '1', externalId: '40', text: 'first' }),
      message(mine, { chatId: '2', externalId: '40', text: 'other chat' }),
      message(mine, { chatId: '2', externalId: '41', text: 'second' }),
      message(theirs, { chatId: '1', externalId: '41', text: 'other account' }),
    ]);

    const quoted = await messages.findByExternalIds(ref, [
      { chatId: '1', externalId: '40' },
      { chatId: '2', externalId: '41' },
      { chatId: '1', externalId: '41' },
    ]);
    expect(quoted.map((found) => found.text).sort()).toEqual(['first', 'second']);
    expect(await messages.findByExternalIds(ref, [])).toEqual([]);
    expect(await messages.chatsWrittenInSince(ref, [], new Date(0))).toEqual(new Set());
  });
});
