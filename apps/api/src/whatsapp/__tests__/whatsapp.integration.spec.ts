import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_ACCOUNTS_MAX,
  WHATSAPP_CHAT_GRANTS_MAX,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { planOf, sentStatements } from '../../__tests__/sent-statements.spec-support';
import { answerAfterUncommitted } from '../../__tests__/uncommitted-write.spec-support';
import { WhatsappAccountMapper } from '../database/whatsapp-account.mapper';
import { WhatsappAccountOrmEntity } from '../database/whatsapp-account.orm-entity';
import { WhatsappAccountRepository } from '../database/whatsapp-account.repository';
import { WhatsappChatGrantMapper } from '../database/whatsapp-chat-grant.mapper';
import { WhatsappChatGrantOrmEntity } from '../database/whatsapp-chat-grant.orm-entity';
import { WhatsappChatGrantRepository } from '../database/whatsapp-chat-grant.repository';
import { WhatsappKnownChatMapper } from '../database/whatsapp-known-chat.mapper';
import { WhatsappKnownChatOrmEntity } from '../database/whatsapp-known-chat.orm-entity';
import { WhatsappKnownChatRepository } from '../database/whatsapp-known-chat.repository';
import { WhatsappMessageMapper } from '../database/whatsapp-message.mapper';
import { WhatsappMessageOrmEntity } from '../database/whatsapp-message.orm-entity';
import { WhatsappMessageRepository } from '../database/whatsapp-message.repository';
import type { WhatsappMessagesOwed } from '../database/whatsapp-message.repository.port';
import { WhatsappSendClaimOrmEntity } from '../database/whatsapp-send-claim.orm-entity';
import { WhatsappContactWroteDomainEvent } from '../domain/events/whatsapp-contact-wrote.domain-event';
import { WhatsappOwnerWroteDomainEvent } from '../domain/events/whatsapp-owner-wrote.domain-event';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type { WhatsappMessageDraft } from '../domain/whatsapp-message.types';
import { hashWhatsappOwnerCode } from '../domain/whatsapp-owner-code.policy';

/**
 * WhatsApp's two tables against a real Postgres, built by the migrations: a
 * number is read only by its owner, even by a workspace-wide reader; a host
 * holds one number; a message the host sends twice is one row, and a bot's
 * send that arrives after the host's own copy marks that row rather than
 * adding a twin; chats list newest first with their last message and the name
 * last seen; search takes `%` literally; retention deletes only what is old,
 * in batches; and the messages go with their number. For the owner: each of
 * their new messages is placed in its chat by the stored `/new`s and switches
 * (by `seq`, never by text or time) and stages its event once, however often
 * it is delivered; a deleted bot's switches stop counting; the bots' answers
 * to the owner are not counted as sends; and entering a code is a write
 * conditional on the code it was checked against, with wrong tries counted
 * in the row. A number allows a chat once, and forgets what it allowed when
 * it is unlinked; the chats its device reports are kept once each, renamed in
 * place, bounded, and forgotten with it.
 */
describe('whatsapp (integration)', () => {
  let dataSource: DataSource;
  let accounts: WhatsappAccountRepository;
  let messages: WhatsappMessageRepository;
  let grants: WhatsappChatGrantRepository;
  let known: WhatsappKnownChatRepository;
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
      entities: [
        WhatsappAccountOrmEntity,
        WhatsappMessageOrmEntity,
        WhatsappSendClaimOrmEntity,
        WhatsappChatGrantOrmEntity,
        WhatsappKnownChatOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    accounts = new WhatsappAccountRepository(
      dataSource.getRepository(WhatsappAccountOrmEntity),
      new WhatsappAccountMapper(),
      new OutboxService(dataSource),
    );
    messages = new WhatsappMessageRepository(
      dataSource.getRepository(WhatsappMessageOrmEntity),
      new WhatsappMessageMapper(),
      new OutboxService(dataSource),
    );
    grants = new WhatsappChatGrantRepository(
      dataSource.getRepository(WhatsappChatGrantOrmEntity),
      new WhatsappChatGrantMapper(),
    );
    known = new WhatsappKnownChatRepository(
      dataSource.getRepository(WhatsappKnownChatOrmEntity),
      new WhatsappKnownChatMapper(),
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

  const number = (userId: UserId, host = hostId) =>
    WhatsappAccountEntity.link({ organizationId, userId, hostId: host, label: 'Spare' });

  function message(
    account: WhatsappAccountEntity,
    overrides: Partial<WhatsappMessageDraft> = {},
  ): WhatsappMessageDraft {
    return {
      accountId: account.id,
      organizationId: account.organizationId,
      externalId: randomUUID().slice(0, 10),
      chatId: '34600333444@s.whatsapp.net',
      chatKind: 'direct',
      chatName: 'Marta',
      senderId: '34600333444@s.whatsapp.net',
      senderName: 'Marta',
      fromMe: false,
      text: 'Are we still on for Tuesday?',
      media: null,
      quotedId: null,
      sentAt: new Date(),
      sentByBotId: null,
      voiceSeconds: null,
      transcript: null,
      switchesToBotId: null,
      isReply: false,
      mentions: [],
      quotedSenderId: null,
      ...overrides,
    };
  }

  it('reads a number only for its owner, a workspace-wide reader included', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);

    expect((await accounts.findOwnById(scopeOf(ana), mine.id)).isSome()).toBe(true);
    expect((await accounts.findOwnById(scopeOf(ben, true), mine.id)).isNone()).toBe(true);
    expect(await accounts.findAllOwn(scopeOf(ben, true))).toEqual([]);
    expect((await accounts.findByHostForSystem(hostId)).unwrap().id).toBe(mine.id);
  });

  // What breaks this: a chat allowed twice on one number (two bots answering
  // it), or a number's grants outliving it.
  it('allows a chat once per number, and forgets its grants when the number is unlinked', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const of = { organizationId, accountId: mine.id };
    const family = () =>
      WhatsappChatGrantEntity.allow({
        ...of,
        chatId: '120363000000000001@g.us',
        chatKind: 'group',
        chatName: 'Family',
        botId: null,
        grantedByBotId: null,
      });
    expect(await grants.insert(family(), WHATSAPP_CHAT_GRANTS_MAX)).toBe('inserted');
    expect(await grants.insert(family(), WHATSAPP_CHAT_GRANTS_MAX)).toBe('taken');
    expect(await grants.findAll(of)).toHaveLength(1);

    await accounts.delete(mine);
    expect(await grants.findAll(of)).toEqual([]);
  });

  async function insertBot(): Promise<BotId> {
    const [{ id }]: { id: BotId }[] = await dataSource.query(
      `INSERT INTO bot ("organizationId", "name") VALUES ($1, 'Juno') RETURNING id`,
      [organizationId],
    );
    return id;
  }

  describe('a change of who answers a set of chats', () => {
    let of: { organizationId: OrganizationId; accountId: string };
    const allowed = (chatId: string, botId: BotId | null = null) =>
      WhatsappChatGrantEntity.allow({
        ...of,
        chatId,
        chatKind: 'direct',
        chatName: chatId,
        botId,
        grantedByBotId: null,
      });
    const standing = async () =>
      new Map((await grants.findAll(of)).map((grant) => [grant.chatId, grant]));

    beforeEach(async () => {
      const mine = number(ana);
      await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
      of = { organizationId, accountId: mine.id };
    });

    // What breaks this: a route that fails half way leaving some chats answered
    // by the new bot and the rest by the old one.
    it('writes none of it when one chat cannot be written, and all of it on the retry', async () => {
      const [gone, moved] = [allowed('1@s.whatsapp.net'), allowed('2@s.whatsapp.net')];
      for (const grant of [gone, moved]) await grants.insert(grant, WHATSAPP_CHAT_GRANTS_MAX);
      const bot = await insertBot();
      moved.answerAs(bot, new Date());
      const changes = (botId: BotId) => ({
        delete: [gone],
        save: [moved],
        insert: [allowed('3@s.whatsapp.net', bot), allowed('4@s.whatsapp.net', botId)],
      });

      await expect(grants.route(of, changes(newId()), WHATSAPP_CHAT_GRANTS_MAX)).rejects.toThrow();
      let now = await standing();
      expect([...now.keys()].sort()).toEqual(['1@s.whatsapp.net', '2@s.whatsapp.net']);
      expect(now.get('2@s.whatsapp.net')?.botId).toBeNull();

      // Twice: a request sent again changes nothing the first did not.
      for (const _ of [1, 2]) await grants.route(of, changes(bot), WHATSAPP_CHAT_GRANTS_MAX);
      now = await standing();
      expect([...now].map(([chatId, grant]) => [chatId, grant.botId]).sort()).toEqual([
        ['2@s.whatsapp.net', bot],
        ['3@s.whatsapp.net', bot],
        ['4@s.whatsapp.net', bot],
      ]);
    });

    // What breaks this: a chat a bot allowed meanwhile losing who allowed it or
    // the stop its person asked for.
    it('keeps the grant a chat was given meanwhile, its stop included, with this change’s bot', async () => {
      const raced = allowed('1@s.whatsapp.net');
      raced.stop(new Date());
      await grants.insert(raced, WHATSAPP_CHAT_GRANTS_MAX);
      await grants.save(raced, ['stoppedAt']);
      const bot = await insertBot();

      await grants.route(
        of,
        { delete: [], save: [], insert: [allowed('1@s.whatsapp.net', bot)] },
        WHATSAPP_CHAT_GRANTS_MAX,
      );

      const kept = (await standing()).get('1@s.whatsapp.net');
      expect(kept?.id).toBe(raced.id);
      expect(kept?.isStopped).toBe(true);
      expect(kept?.botId).toBe(bot);
    });

    describe('while the person asks the number to stop', () => {
      const chatId = '1@s.whatsapp.net';
      const read = async () => (await grants.findByChat(of, chatId)).unwrap();

      beforeEach(async () => {
        await grants.insert(allowed(chatId), WHATSAPP_CHAT_GRANTS_MAX);
      });

      // What breaks this: a write putting back the columns it only read, so a bot
      // writes to a person who asked it to stop, or the old bot answers again.
      it.each([
        ['one chat’s bot', (grant: WhatsappChatGrantEntity) => grants.save(grant, ['botId'])],
        [
          'a set of chats’ bot',
          (grant: WhatsappChatGrantEntity) =>
            grants.route(of, { delete: [], save: [grant], insert: [] }, WHATSAPP_CHAT_GRANTS_MAX),
        ],
      ])('keeps the stop and the new bot when %s changes at once', async (_what, choose) => {
        const bot = await insertBot();
        for (const stopFirst of [true, false]) {
          const [choosing, stopping] = [await read(), await read()];
          choosing.answerAs(stopFirst ? bot : null, new Date());
          if (stopFirst) stopping.stop(new Date());
          else stopping.resume(new Date());
          const writes = [() => grants.save(stopping, ['stoppedAt']), () => choose(choosing)];
          for (const write of stopFirst ? writes : writes.reverse()) await write();

          const now = await read();
          expect([now.isStopped, now.botId]).toEqual([stopFirst, stopFirst ? bot : null]);
        }
      });
    });

    // What breaks this: grants counted before they are written, or by a write that
    // does not wait for the others, so a number allows more chats than it may.
    it.each([
      ['one by one', () => true],
      ['in Settings', () => false],
      ['both ways', (n: number) => n % 2 === 0],
    ])(
      'never allows more chats than the limit when many are allowed at once, %s',
      async (_how, oneByOne) => {
        const limit = 3;
        const bot = await insertBot();
        const chats = Array.from({ length: 8 }, (_, n) => `${n}@s.whatsapp.net`);
        const outcomes = await Promise.all(
          chats.map((chatId, n) =>
            oneByOne(n)
              ? grants.insert(allowed(chatId), limit)
              : grants.route(of, { delete: [], save: [], insert: [allowed(chatId, bot)] }, limit),
          ),
        );
        expect(outcomes.filter((outcome) => outcome !== 'limit_reached')).toHaveLength(limit);
        expect((await standing()).size).toBe(limit);
      },
    );

    // What breaks this: a full number that can no longer swap one chat for another,
    // allow again a chat it has, or change who answers one; or a refused change
    // that wrote half of what was asked.
    it('counts what a change leaves, and writes nothing of one that would pass the limit', async () => {
      const [one, two] = [allowed('1@s.whatsapp.net'), allowed('2@s.whatsapp.net')];
      for (const grant of [one, two]) await grants.insert(grant, 2);
      const bot = await insertBot();
      const third = allowed('3@s.whatsapp.net', bot);

      two.answerAs(bot, new Date());
      const over = { delete: [], save: [two], insert: [third] };
      expect(await grants.route(of, over, 2)).toBe('limit_reached');
      let now = await standing();
      expect([...now.keys()].sort()).toEqual(['1@s.whatsapp.net', '2@s.whatsapp.net']);
      expect(now.get('2@s.whatsapp.net')?.botId).toBeNull();

      expect(await grants.insert(allowed('1@s.whatsapp.net'), 2)).toBe('taken');
      // Read as not allowed yet, and allowed meanwhile: it is counted once.
      const again = { delete: [], save: [], insert: [allowed('1@s.whatsapp.net', bot)] };
      expect(await grants.route(of, again, 2)).toBe('routed');
      // Past a limit it once kept, who answers can still change.
      expect(await grants.route(of, { delete: [], save: [two], insert: [] }, 1)).toBe('routed');
      expect(await grants.route(of, { delete: [one], save: [], insert: [third] }, 2)).toBe(
        'routed',
      );
      now = await standing();
      expect([...now].map(([chatId, grant]) => [chatId, grant.botId]).sort()).toEqual([
        ['2@s.whatsapp.net', bot],
        ['3@s.whatsapp.net', bot],
      ]);
    });

    // What breaks this: one number's full list refusing another number's first chat.
    it('counts each number’s chats apart', async () => {
      await grants.insert(allowed('1@s.whatsapp.net'), 1);
      const other = number(ben, await insertHost(ben));
      await accounts.insert(other, WHATSAPP_ACCOUNTS_MAX);
      of = { organizationId, accountId: other.id };
      expect(await grants.insert(allowed('1@s.whatsapp.net'), 1)).toBe('inserted');
      const more = { delete: [], save: [], insert: [allowed('2@s.whatsapp.net')] };
      expect(await grants.route(of, more, 2)).toBe('routed');
    });

    // What breaks this: two changes taking the same rows in two orders, which
    // Postgres ends by failing one of them.
    it('lets changes of the same chats at once wait for each other, never deadlock', async () => {
      const chats = Array.from({ length: 20 }, (_, n) => `${n}@s.whatsapp.net`);
      const [one, two] = [await insertBot(), await insertBot()];
      for (let round = 0; round < 5; round++) {
        await Promise.all([
          grants.route(
            of,
            { delete: [], save: [], insert: chats.map((c) => allowed(c, testId(one))) },
            WHATSAPP_CHAT_GRANTS_MAX,
          ),
          grants.route(
            of,
            {
              delete: [],
              save: [],
              insert: [...chats].reverse().map((c) => allowed(c, testId(two))),
            },
            WHATSAPP_CHAT_GRANTS_MAX,
          ),
        ]);
        const bots = new Set([...(await standing()).values()].map((grant) => grant.botId));
        expect(bots.size).toBe(1);
      }
      expect((await standing()).size).toBe(20);
    });
  });

  // What breaks this: a report sent again adding twins, a renamed group
  // keeping its old name, a device reporting without bound, a group left
  // kept forever and filling the cap, or a number's chats outliving it.
  it('keeps each reported chat once, renames it in place, stops at the cap, forgets the stale, and forgets them on unlink', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const of = { organizationId, accountId: mine.id };
    const family = { chatId: '120363000000000001@g.us', chatKind: 'group' as const };
    const longAgo = systemClock.now().subtract(Duration.days(1)).toDate();
    await known.record(of, [{ ...family, chatName: 'Family' }], 2, longAgo);
    await known.record(
      of,
      [
        { ...family, chatName: 'Family 🏠' },
        { chatId: '34600333444@s.whatsapp.net', chatKind: 'direct', chatName: 'Marta' },
        { chatId: '34600333555@s.whatsapp.net', chatKind: 'direct', chatName: 'Pau' },
      ],
      2,
      longAgo,
    );
    expect(await known.findAll(of, 10)).toEqual([
      { ...family, chatName: 'Family 🏠' },
      { chatId: '34600333444@s.whatsapp.net', chatKind: 'direct', chatName: 'Marta' },
    ]);

    // Frames that arrive side by side take turns, so together they never
    // pass the cap.
    const cap = (await known.findAll(of, 10)).length + 1;
    await Promise.all(
      ['34600333601', '34600333602', '34600333603'].map((digits) =>
        known.record(
          of,
          [{ chatId: `${digits}@s.whatsapp.net`, chatKind: 'direct', chatName: digits }],
          cap,
          longAgo,
        ),
      ),
    );
    expect(await known.findAll(of, 10)).toHaveLength(cap);

    // A report once the others went stale forgets them, which frees the cap.
    await known.record(
      of,
      [{ chatId: '34600333555@s.whatsapp.net', chatKind: 'direct', chatName: 'Pau' }],
      2,
      systemClock.now().add(Duration.minutes(1)).toDate(),
    );
    expect(await known.findAll(of, 10)).toEqual([
      { chatId: '34600333555@s.whatsapp.net', chatKind: 'direct', chatName: 'Pau' },
    ]);

    await accounts.delete(mine);
    expect(await known.findAll(of, 10)).toEqual([]);
  });

  it('holds one number per host', async () => {
    const landed = await Promise.all(
      [number(ana), number(ben)].map((one) => accounts.insert(one, WHATSAPP_ACCOUNTS_MAX)),
    );
    expect([...landed].sort()).toEqual(['inserted', 'taken']);
    const holder = landed[0] === 'inserted' ? ana : ben;
    expect((await accounts.findByHostForSystem(hostId)).unwrap().userId).toBe(holder);
  });

  // What breaks this: a person's numbers counted before one is added, so several
  // added at once all find room.
  it('adds a person’s numbers one at a time, so those added at once never pass the limit', async () => {
    const hosts = await Promise.all(Array.from({ length: 5 }, () => insertHost(ana)));
    const outcomes = await Promise.all(hosts.map((host) => accounts.insert(number(ana, host), 2)));
    expect(outcomes.filter((outcome) => outcome === 'inserted')).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome === 'limit_reached')).toHaveLength(3);
    expect(await accounts.findAllOwn(scopeOf(ana))).toHaveLength(2);
    // A full person takes no room from anyone else.
    expect(await accounts.insert(number(ben), 2)).toBe('inserted');
    // Nor do those of one workspace take room in another.
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Other', $2)`,
      [organizationId, `other-${organizationId.slice(0, 8)}`],
    );
    expect(await accounts.insert(number(ana, await insertHost(ana)), 1)).toBe('inserted');
  });

  // What breaks this: the host's index refusing the later of two people with a
  // server error, because neither saw the other's row before writing.
  it('says a host is taken when someone else’s lands between the look and the write', async () => {
    const outcome = await answerAfterUncommitted(
      dataSource,
      (manager) =>
        manager
          .getRepository(WhatsappAccountOrmEntity)
          .insert(new WhatsappAccountMapper().toPersistence(number(ben))),
      () => accounts.insert(number(ana), WHATSAPP_ACCOUNTS_MAX),
    );
    expect(outcome).toBe('taken');
  });

  // What breaks this: the second of two first connects on one host refused for
  // the place the first took.
  it('says a host is taken before that the person holds as many as they may', async () => {
    await accounts.insert(number(ana), 1);
    expect(await accounts.insert(number(ana), 1)).toBe('taken');
    expect(await accounts.insert(number(ben), 1)).toBe('taken');
  });

  it('keeps the host’s report across a save', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    mine.report(
      { state: 'connected', phone: '34600111222@s.whatsapp.net', name: 'Ana' },
      new Date(),
    );
    await accounts.save(mine);
    expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap()).toMatchObject({
      status: 'connected',
      phone: '34600111222@s.whatsapp.net',
      displayName: 'Ana',
    });
  });

  // What breaks this: a report, or a pairing, writing back what it only read of
  // the other: the label just typed, or the number just learned.
  it('keeps the label of a pairing and the number of a report that land at once', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const read = async () => (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
    const [reporting, pairing] = [await read(), await read()];

    pairing.repair('Travel', new Date());
    await accounts.saveRepair(pairing);
    reporting.report(
      { state: 'connected', phone: '34600111222@s.whatsapp.net', name: 'Ana' },
      new Date(),
    );
    await accounts.save(reporting);
    expect(await read()).toMatchObject({ label: 'Travel', status: 'connected' });

    const again = pairing;
    again.repair('Shop', new Date());
    await accounts.saveRepair(again);
    expect(await read()).toMatchObject({
      label: 'Shop',
      status: 'pairing',
      phone: '34600111222@s.whatsapp.net',
      displayName: 'Ana',
    });
  });

  // What breaks this: the day's sends counted before a send is written down, so
  // sends made at once are each counted without the others and all go.
  it('lets no more sends through at once than the day has left', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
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
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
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
      message(mine, { externalId: '71', fromMe: true, sentByBotId: botId, sentAt: new Date() }),
      await claimed(),
    );
    await messages.releaseBotSend(ref, await claimed());
    const unanswered = await claimed();
    expect(await messages.claimBotSend(ref, since, 2)).toEqual({
      outcome: 'over_cap',
      sentInWindow: 2,
    });

    await dataSource.query(
      `UPDATE whatsapp_send_claim SET "createdAt" = now() - interval '2 minutes' WHERE id = $1`,
      [unanswered],
    );
    await claimed();
    expect(
      await dataSource.query(`SELECT id FROM whatsapp_send_claim WHERE id = $1`, [unanswered]),
    ).toEqual([]);
  });

  it('stores a message the host sends twice once, and marks a bot’s send on the host’s copy', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const botId = newId<BotId>();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
      [botId, organizationId],
    );
    const once = message(mine, { externalId: 'dup' });
    await messages.insertMany([once]);
    await messages.insertMany([once]);
    const echo = message(mine, { externalId: 'sent-1', fromMe: true });
    await messages.insertMany([echo]);
    await messages.recordBotSend({ ...echo, sentByBotId: botId });

    const kept = await messages.findInChat(ref, once.chatId, 10, null);
    expect(kept).toHaveLength(2);
    expect(
      await messages.claimBotSend(ref, systemClock.now().subtract(Duration.minutes(1)).toDate(), 1),
    ).toEqual({
      outcome: 'over_cap',
      sentInWindow: 1,
    });
  });

  // What breaks this: a chat that answered once counted as silent, a chat
  // with only two of the bot's messages refused, or a stop not kept.
  it('finds the chats whose last messages are all the number’s own, and keeps a chat’s stop', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const at = (minutes: number) => systemClock.now().subtract(Duration.minutes(minutes)).toDate();
    const silent = '34600000001@s.whatsapp.net';
    const answered = '34600000002@s.whatsapp.net';
    const short = '34600000003@s.whatsapp.net';
    await messages.insertMany([
      message(mine, { chatId: silent, sentAt: at(9) }),
      message(mine, { chatId: silent, fromMe: true, sentAt: at(8) }),
      message(mine, { chatId: silent, fromMe: true, sentAt: at(7) }),
      message(mine, { chatId: silent, fromMe: true, sentAt: at(6) }),
      message(mine, { chatId: answered, fromMe: true, sentAt: at(9) }),
      message(mine, { chatId: answered, fromMe: true, sentAt: at(8) }),
      message(mine, { chatId: answered, sentAt: at(7) }),
      message(mine, { chatId: answered, fromMe: true, sentAt: at(6) }),
      message(mine, { chatId: short, fromMe: true, sentAt: at(9) }),
      message(mine, { chatId: short, fromMe: true, sentAt: at(8) }),
    ]);
    expect([...(await messages.findUnanswered(ref, [silent, answered, short], 3))]).toEqual([
      silent,
    ]);
    expect(await messages.findUnanswered(ref, [], 3)).toEqual(new Set());
    const kept = message(mine, { chatId: short, externalId: 'kept-1' });
    await messages.insertMany([kept]);
    expect(
      await messages.findStored(ref, [kept, { chatId: short, externalId: 'never-1' }]),
    ).toEqual(new Set([`${short}/kept-1`]));

    const marta = WhatsappChatGrantEntity.allow({
      ...ref,
      chatId: silent,
      chatKind: 'direct',
      chatName: 'Marta',
      botId: null,
      grantedByBotId: null,
    });
    await grants.insert(marta, WHATSAPP_CHAT_GRANTS_MAX);
    marta.stop(new Date());
    await grants.save(marta, ['stoppedAt']);
    expect((await grants.findByChat(ref, silent)).unwrap().isStopped).toBe(true);
  });

  // What breaks this: a second delivery of the wake overwriting what the first heard, a
  // transcript written onto another number's row, or a NUL in one failing the turn.
  it('keeps a voice note’s first transcript, on that number’s row alone', async () => {
    const mine = number(ana);
    const theirs = number(ana, newId());
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
    const ref = { organizationId, accountId: mine.id };
    const [note] = await messages.insertMany([
      message(mine, { text: '', media: 'audio', voiceSeconds: 12 }),
    ]);
    const id = note?.id ?? '';

    await messages.saveTranscript({ organizationId, accountId: theirs.id }, id, 'not mine');
    expect((await messages.findById(ref, id)).unwrap().transcript).toBeNull();
    // A NUL from the speech provider is dropped, not refused by Postgres.
    await messages.saveTranscript(ref, id, 'Call\u0000 the bank');
    await messages.saveTranscript(ref, id, 'Call the bank later');

    expect((await messages.findById(ref, id)).unwrap()).toMatchObject({
      media: 'audio',
      voiceSeconds: 12,
      transcript: 'Call the bank',
    });
  });

  it('lists chats newest first with their last message and the name last seen', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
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
        chatId: '1203@g.us',
        chatKind: 'group',
        chatName: 'Family',
        sentAt: now.subtract(Duration.seconds(2)).toDate(),
      }),
    ]);

    const chats = await messages.findChats(ref, 10);

    expect(chats.map((chat) => [chat.chatId, chat.chatName, chat.messageCount])).toEqual([
      ['34600333444@s.whatsapp.net', 'Marta R', 2],
      ['1203@g.us', 'Family', 1],
    ]);
    expect(chats[0]?.last.text).toBe('latest from Marta');
    expect((await messages.findChats(ref, 1)).map((chat) => chat.chatId)).toEqual([
      '34600333444@s.whatsapp.net',
    ]);
  });

  it('searches text ignoring case, taking % literally', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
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

  it('deletes only old messages, a batch at a time, and every message with its number', async () => {
    const mine = number(ana);
    await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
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
    expect(await messages.findInChat(ref, '34600333444@s.whatsapp.net', 10, null)).toHaveLength(1);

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
    // Within the cap, as nearly every batch is, nothing is picked to delete.
    const within = await sentStatements(() => messages.pruneBeyond(ref, 3, 500));
    expect(within.filter(({ sql }) => sql.startsWith('DELETE'))).toEqual([]);
    expect(await messages.pruneBeyond(ref, 2, 500)).toBe(1);
    expect(
      (await messages.findInChat(ref, '34600333444@s.whatsapp.net', 10, null)).map(
        (kept) => kept.text,
      ),
    ).not.toContain('older');

    await accounts.delete(mine);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM whatsapp_message WHERE "accountId" = $1`,
      [mine.id],
    );
    expect(count).toBe(0);
  });

  // WhatsApp dates a message to the second, so many share an instant. What breaks this:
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
        account: WhatsappAccountEntity,
        overrides: Partial<WhatsappMessageDraft>[],
      ): Promise<string[]> {
        const ids = idsOf(overrides.length);
        const mapper = new WhatsappMessageMapper();
        const rows = overrides.map((override, n) => ({
          ...mapper.toPersistence(message(account, { sentAt: instant, ...override })),
          id: ids[n],
        }));
        if (stored === 'highest id first') rows.reverse();
        await dataSource.getRepository(WhatsappMessageOrmEntity).insert(rows);
        return ids;
      }

      async function keptOf(accountId: string): Promise<string[]> {
        const rows: { id: string }[] = await dataSource.query(
          `SELECT id FROM whatsapp_message WHERE "accountId" = $1 ORDER BY id`,
          [accountId],
        );
        return rows.map((row) => row.id);
      }

      async function twoAccounts() {
        const mine = number(ana);
        const other = number(ana, await insertHost(ana));
        await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
        await accounts.insert(other, WHATSAPP_ACCOUNTS_MAX);
        return { mine, other, ref: { organizationId, accountId: mine.id } };
      }

      /** The same number, asked for from a workspace that does not hold it. */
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
        expect(await planOf(dataSource, sent[1])).toContain('IDX_whatsapp_message_account_sent');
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
        expect(await planOf(dataSource, sent[0])).toContain('IDX_whatsapp_message_account_sent');
        expect(await keptOf(mine.id)).toEqual(ids.slice(3));
        expect(await messages.pruneBefore(ref, after, 3)).toBe(3);
        expect(await keptOf(mine.id)).toEqual(ids.slice(6));
        expect(await messages.pruneBefore(ref, after, 3)).toBe(1);
        expect(await keptOf(other.id)).toEqual(others);
      });

      it('lists the chats of the highest last ids, the same on every read, in that account alone', async () => {
        const { mine, other, ref } = await twoAccounts();
        const chatOf = (n: number) => `${500 - n}@s.whatsapp.net`;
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

      it('takes a chat’s last message and its name from the highest id that has one', async () => {
        const { mine, ref } = await twoAccounts();
        const chatId = '700@s.whatsapp.net';
        const ids = await store(mine, [
          { chatId, chatName: 'Older name' },
          { chatId, chatName: 'Newer name' },
          { chatId, chatName: null, text: 'last' },
        ]);
        const expected = {
          chatName: 'Newer name',
          messageCount: 3,
          last: { id: ids[2], text: 'last' },
        };

        expect(await messages.findChats(ref, 10)).toMatchObject([expected]);
      });
    },
  );

  describe('the owner’s chat', () => {
    const OWNER = '34600999888@s.whatsapp.net';
    let mine: WhatsappAccountEntity;
    let defaultBot: BotId;
    let shop: BotId;

    async function insertBot(name: string): Promise<BotId> {
      const id = newId<BotId>();
      await dataSource.query(
        `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, $3)`,
        [id, organizationId, name],
      );
      return id;
    }

    beforeEach(async () => {
      mine = number(ana);
      await accounts.insert(mine, WHATSAPP_ACCOUNTS_MAX);
      defaultBot = await insertBot('Juno');
      shop = await insertBot('Shop');
    });

    const fromOwner = (text: string, overrides: Partial<WhatsappMessageDraft> = {}) =>
      message(mine, { chatId: OWNER, senderId: OWNER, chatName: 'Me', text, ...overrides });

    /** What intake owes the owner's messages: an event for each, carrying its place. */
    const owed: () => WhatsappMessagesOwed = () => ({
      answeringBotId: defaultBot,
      isOwners: (draft) => !draft.fromMe && draft.senderId === OWNER,
      eventFor: (stored, place) =>
        new WhatsappOwnerWroteDomainEvent({
          aggregateId: mine.id,
          organizationId,
          userId: ana,
          accountId: mine.id,
          chatId: stored.chatId,
          messageRowId: stored.id,
          seq: stored.seq,
          botId: place.botId ?? testId(''),
          conversationStartsAt: place.startsAt,
          startsHere: place.startsAt === stored.seq,
          command: 'message',
          text: stored.text,
          image: false,
          voiceNote: false,
        }),
    });

    async function stagedFor(rowId: string): Promise<number> {
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int AS count FROM outbox_message
          WHERE "aggregateId" = $1 AND payload->>'messageRowId' = $2`,
        [mine.id, rowId],
      );
      return count;
    }

    // What breaks this: a redelivered batch answered twice, or moving where a conversation starts.
    it('stores a batch delivered twice once, staging its event once and keeping its seq', async () => {
      const batch = [fromOwner('what sold?', { externalId: 'A1' })];
      const [first] = await messages.insertMany(batch, owed());
      const again = await messages.insertMany(batch, owed());

      expect(again).toEqual([]);
      expect(first?.place).toEqual({ botId: defaultBot, startsAt: '0' });
      expect(await stagedFor(first?.id ?? '')).toBe(1);
      const [{ seq }] = await dataSource.query(
        `SELECT seq::text AS seq FROM whatsapp_message WHERE id = $1`,
        [first?.id],
      );
      expect(seq).toBe(first?.seq);
    });

    // What breaks this: a contact's message in an allowed chat waking its bot
    // twice when the host resends the batch, or its mentions written to a
    // column that does not exist.
    it('stages a contact’s wake with its message, once however often the batch comes', async () => {
      const group = '120363000000000001@g.us';
      const contactOwed = (): WhatsappMessagesOwed => ({
        ...owed(),
        contactEventFor: (stored) =>
          stored.mentions.length > 0
            ? new WhatsappContactWroteDomainEvent({
                aggregateId: mine.id,
                organizationId,
                userId: ana,
                accountId: mine.id,
                chatId: stored.chatId,
                chatKind: stored.chatKind,
                chatName: stored.chatName,
                senderId: stored.senderId,
                senderName: stored.senderName,
                messageRowId: stored.id,
                seq: stored.seq,
                botId: defaultBot,
                text: stored.text,
                image: false,
              })
            : null,
      });
      const batch = [
        message(mine, { chatId: group, chatKind: 'group', externalId: 'G1' }),
        message(mine, {
          chatId: group,
          chatKind: 'group',
          externalId: 'G2',
          mentions: ['34611000000@s.whatsapp.net'],
        }),
      ];
      const [quiet, spoken] = await messages.insertMany(batch, contactOwed());
      await messages.insertMany(batch, contactOwed());

      expect(quiet?.place).toBeNull();
      expect(await stagedFor(quiet?.id ?? '')).toBe(0);
      expect(await stagedFor(spoken?.id ?? '')).toBe(1);
    });

    // What breaks this: a conversation start or a switch lost between batches, or a stranger's /new counted.
    it('places each message after the later of the last /new and the last switch, with that switch’s bot', async () => {
      const [hello] = await messages.insertMany([fromOwner('hello')], owed());
      const [, , afterSwitch] = await messages.insertMany(
        [
          fromOwner('/new'),
          fromOwner('Shop: what sold?', { switchesToBotId: shop }),
          fromOwner('and yesterday?'),
        ],
        owed(),
      );
      const stranger = '34600333444@s.whatsapp.net';
      await messages.insertMany(
        [
          message(mine, { chatId: stranger, senderId: stranger, text: '/new' }),
          fromOwner('/new', { fromMe: true }),
        ],
        owed(),
      );
      const [later] = await messages.insertMany([fromOwner('anything else?')], owed());
      const [renewed] = await messages.insertMany([fromOwner('/NEW ')], owed());

      expect(hello?.place).toEqual({ botId: defaultBot, startsAt: '0' });
      const switchSeq = String(BigInt(afterSwitch?.seq ?? '0') - 1n);
      expect(afterSwitch?.place).toEqual({ botId: shop, startsAt: switchSeq });
      expect(later?.place).toEqual({ botId: shop, startsAt: switchSeq });
      expect(renewed?.place).toEqual({ botId: shop, startsAt: renewed?.seq });
      expect(
        (await messages.findSwitchedBot({ organizationId, accountId: mine.id }, OWNER)).unwrap(),
      ).toBe(shop);
    });

    // What breaks this: an owner in Brazil confirmed with the ninth digit while WhatsApp
    // writes their number without it, whose /new is answered but starts nothing.
    it('starts a conversation at the owner’s /new whichever form WhatsApp writes their number in', async () => {
      const written = '551187654321@s.whatsapp.net';
      const fromBrazil = (text: string) =>
        message(mine, { chatId: written, senderId: written, chatName: 'Me', text });
      const brazil = (): WhatsappMessagesOwed => ({
        ...owed(),
        isOwners: (draft) => !draft.fromMe && draft.chatId === written,
      });
      await messages.insertMany([fromBrazil('hello')], brazil());
      const [renewed, after] = await messages.insertMany(
        [fromBrazil('/new'), fromBrazil('fresh start')],
        brazil(),
      );

      expect(after?.place?.startsAt).toBe(renewed?.seq);
    });

    // What breaks this: a "Name: …" for the bot already answering counted as a switch, so an
    // owner who prefixes every message gets a fresh conversation on each one.
    it('keeps one conversation while the owner names the bot that already answers', async () => {
      const [first] = await messages.insertMany(
        [fromOwner('Shop: what sold today?', { switchesToBotId: shop })],
        owed(),
      );
      const [again] = await messages.insertMany(
        [fromOwner('Shop: and yesterday?', { switchesToBotId: shop })],
        owed(),
      );
      const [juno] = await messages.insertMany(
        [fromOwner('Juno: hi', { switchesToBotId: defaultBot })],
        owed(),
      );
      const [junoAgain] = await messages.insertMany(
        [fromOwner('Juno: still you?', { switchesToBotId: defaultBot })],
        owed(),
      );
      const [back] = await messages.insertMany(
        [fromOwner('Shop: back', { switchesToBotId: shop })],
        owed(),
      );

      expect(first?.place).toEqual({ botId: shop, startsAt: first?.seq });
      expect(again?.place).toEqual({ botId: shop, startsAt: first?.seq });
      expect(juno?.place).toEqual({ botId: defaultBot, startsAt: juno?.seq });
      expect(junoAgain?.place).toEqual({ botId: defaultBot, startsAt: juno?.seq });
      expect(back?.place).toEqual({ botId: shop, startsAt: back?.seq });
    });

    // What breaks this: naming the number's default bot, with no other bot switched to, starting it afresh.
    it('keeps the default bot’s conversation when the owner names it', async () => {
      const [hello] = await messages.insertMany([fromOwner('hello')], owed());
      const [named] = await messages.insertMany(
        [fromOwner('Juno: more', { switchesToBotId: defaultBot })],
        owed(),
      );

      expect(hello?.place).toEqual({ botId: defaultBot, startsAt: '0' });
      expect(named?.place).toEqual({ botId: defaultBot, startsAt: '0' });
    });

    // What breaks this: FK_whatsapp_message_switches_to_bot not SET NULL, or the chat stuck on a deleted bot.
    it('forgets a deleted bot’s switches, so the chat falls back to the default', async () => {
      await messages.insertMany([fromOwner('Shop: hi', { switchesToBotId: shop })], owed());
      await dataSource.query(`DELETE FROM bot WHERE id = $1`, [shop]);
      const [next] = await messages.insertMany([fromOwner('still there?')], owed());

      expect(next?.place).toEqual({ botId: defaultBot, startsAt: '0' });
      expect(
        (await messages.findSwitchedBot({ organizationId, accountId: mine.id }, OWNER)).isNone(),
      ).toBe(true);
    });

    // What breaks this: the owner's conversation using up the bots' 100 sends a day.
    it('counts a bot’s sends toward its day, but not its answers to the owner', async () => {
      const ref = { organizationId, accountId: mine.id };
      await messages.recordBotSend(
        message(mine, { externalId: 'S1', fromMe: true, sentByBotId: defaultBot }),
      );
      await messages.recordBotSend(
        message(mine, {
          externalId: 'R1',
          chatId: OWNER,
          fromMe: true,
          sentByBotId: defaultBot,
          isReply: true,
          quotedId: 'A1',
        }),
      );
      expect(
        await messages.claimBotSend(
          ref,
          systemClock.now().subtract(Duration.minutes(1)).toDate(),
          1,
        ),
      ).toEqual({
        outcome: 'over_cap',
        sentInWindow: 1,
      });
      expect((await messages.findInChat(ref, OWNER, 10, null))[0]?.quotedId).toBe('A1');
    });

    // What breaks this: a code entered against a replaced one confirming, or parallel guesses past five.
    it('confirms only against the waiting code, and counts every wrong try in the row', async () => {
      mine.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' }, new Date());
      await accounts.save(mine);
      const named = mine.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(mine);
      const usedCodeHash = mine.ownerCodeHash ?? '';

      // A copy loaded before a new code was asked for loses.
      const stale = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
      mine.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(mine);
      stale.confirmOwner(named?.code ?? '', new Date());
      expect(await accounts.saveOwner(stale, usedCodeHash)).toBe(false);
      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap().ownerPhone).toBeNull();

      // Five wrong tries at once all count, and lock the code.
      const current = mine.ownerCodeHash ?? '';
      const tries = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const copy = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
          copy.confirmOwner('not-it', new Date());
          return accounts.saveOwner(copy, current);
        }),
      );
      expect(tries.filter(Boolean)).toHaveLength(5);
      const locked = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
      expect(locked.ownerCodeAttempts).toBe(5);
      expect(locked.ownerCodeHash).not.toBe(hashWhatsappOwnerCode('not-it'));
    });

    // What breaks this: two code requests overlap, the first one's send fails after the
    // second's was sent, and forgetting the first drops the code the owner just received.
    it('forgets a failed code only while it is still the one waiting', async () => {
      mine.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(mine);
      const failed = mine.ownerCodeHash ?? '';
      const newer = (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
      newer.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(newer);
      const sent = newer.ownerCodeHash ?? '';

      mine.forgetOwnerCode();
      await accounts.saveOwnerCode(mine, failed);
      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap().ownerCodeHash).toBe(sent);

      // Its own failure does forget it.
      newer.forgetOwnerCode();
      await accounts.saveOwnerCode(newer, sent);
      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap().ownerCodeHash).toBeNull();
    });

    it('confirms the owner with the waiting code, clearing it', async () => {
      const named = mine.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(mine);
      const usedCodeHash = mine.ownerCodeHash ?? '';
      expect(mine.confirmOwner(named?.code ?? '', new Date())).toBe('confirmed');
      expect(await accounts.saveOwner(mine, usedCodeHash)).toBe(true);
      expect((await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap()).toMatchObject({
        ownerPhone: OWNER,
        ownerPendingPhone: null,
        ownerCodeHash: null,
        ownerCodeAttempts: 0,
      });
    });

    // What breaks this: a move to another phone forgotten on the next read (the
    // owner's new SIM driving the bot), or a fresh code leaving them held.
    it('keeps the owner’s move to another phone until a new code clears it', async () => {
      const named = mine.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(mine);
      const firstHash = mine.ownerCodeHash ?? '';
      mine.confirmOwner(named?.code ?? '', new Date());
      await accounts.saveOwner(mine, firstHash);
      const read = async () => (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();

      const held = await read();
      expect(
        held.ownerMoved([
          { phone: OWNER, at: systemClock.now().add(Duration.minutes(1)).toDate() },
        ]),
      ).toBe(true);
      expect(await accounts.saveOwnerMoved(held)).toBe(true);
      expect((await read()).isOwnerHeld).toBe(true);

      const again = await read();
      const renamed = again.nameOwner(OWNER, new Date());
      await accounts.saveOwnerCode(again);
      const hash = again.ownerCodeHash ?? '';
      again.confirmOwner(renamed?.code ?? '', new Date());
      await accounts.saveOwner(again, hash);
      expect((await read()).isOwnerHeld).toBe(false);
    });

    describe('once held', () => {
      const read = async () => (await accounts.findOwnById(scopeOf(ana), mine.id)).unwrap();
      const later = (seconds: number) => systemClock.now().add(Duration.seconds(seconds)).toDate();

      beforeEach(async () => {
        const named = mine.nameOwner(OWNER, new Date());
        await accounts.saveOwnerCode(mine);
        const hash = mine.ownerCodeHash ?? '';
        mine.confirmOwner(named?.code ?? '', new Date());
        await accounts.saveOwner(mine, hash);
        const moving = await read();
        moving.ownerMoved([{ phone: OWNER, at: later(60) }]);
        await accounts.saveOwnerMoved(moving);
      });

      // What breaks this: a write of all three times from a copy loaded before
      // "It's me", which holds the owner again as soon as they are trusted.
      it('stays trusted when a line telling them, or an older move, lands after "It’s me"', async () => {
        const [telling, moving, trusting] = [await read(), await read(), await read()];
        trusting.trustOwner(later(120));
        await accounts.saveOwnerTrusted(trusting);

        expect(telling.tellOwnerMoved(new Date())).toBe(true);
        expect(await accounts.saveOwnerTold(telling)).toBe(false);
        expect(moving.ownerMoved([{ phone: OWNER, at: later(90) }])).toBe(true);
        expect(await accounts.saveOwnerMoved(moving)).toBe(false);

        expect(await read()).toMatchObject({ isOwnerHeld: false, ownerMovedToldAt: null });
      });

      it('keeps a move heard while the line telling them was on its way', async () => {
        const [telling, moving] = [await read(), await read()];
        const at = later(90);
        moving.ownerMoved([{ phone: OWNER, at }]);
        expect(await accounts.saveOwnerMoved(moving)).toBe(true);

        telling.tellOwnerMoved(new Date());
        expect(await accounts.saveOwnerTold(telling)).toBe(false);

        expect(await read()).toMatchObject({ ownerMovedAt: at, ownerMovedToldAt: null });
      });
    });
  });
});
