import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  BOT_MEMORY_FACTS_MAX,
  type BotId,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';

/**
 * A bot's dream against real Postgres: the
 * write that swaps the facts it read for the ones it wrote, and its undo.
 * What breaks this: a dream that read a memory the bot has since saved to
 * writing over that save; the person's own facts rewritten; a dated log fact
 * losing its day; an undo that loses what the bot learned after the dream,
 * runs twice, or brings back facts the owner cleared. What the dreamer is sent
 * and how its answer is read is `bot-dream.policy.spec.ts`.
 */

import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, systemClock } from '@oppenheimer/backend-core';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotCopyRegistry } from '../../bots/application/bot-copy.registry';
import { BotMapper } from '../../bots/database/bot.mapper';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BotRepository } from '../../bots/database/bot.repository';
import { BotDocumentMapper } from '../../bots/database/bot-document.mapper';
import { BotDocumentOrmEntity } from '../../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../../bots/database/bot-document-revision.orm-entity';
import { BotMemoryFactMapper } from '../../bots/database/bot-memory-fact.mapper';
import { BotMemoryFactOrmEntity } from '../../bots/database/bot-memory-fact.orm-entity';
import { BotMemoryFactRepository } from '../../bots/database/bot-memory-fact.repository';
import { BotMemoryRewriteRepository } from '../../bots/database/bot-memory-rewrite.repository';
import { BotSkillMapper } from '../../bots/database/bot-skill.mapper';
import { BotEntity } from '../../bots/domain/bot.entity';
import { type BotActor, userActor } from '../../bots/domain/bot.types';
import { BotDocumentEntity } from '../../bots/domain/documents/bot-document.entity';
import { BotMemoryFactEntity } from '../../bots/domain/memory/bot-memory-fact.entity';
import { BotMemoryDreamMapper } from '../database/bot-memory-dream.mapper';
import { BotMemoryDreamOrmEntity } from '../database/bot-memory-dream.orm-entity';
import { BotMemoryDreamRepository } from '../database/bot-memory-dream.repository';
import type { DreamWrite } from '../database/bot-memory-dream.repository.port';
import { BotMemoryDreamClearRepository } from '../database/bot-memory-dream-clear.repository';
import { chatState, memoryClears } from './bot-rows.spec-support';

describe('BotMemoryDreamRepository (integration)', () => {
  let dataSource: DataSource;
  let bots: BotRepository;
  let memory: BotMemoryFactRepository;
  let dreams: BotMemoryDreamRepository;
  let organizationId: OrganizationId;
  let userId: UserId;
  const bot: BotActor = { kind: 'bot' };

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        BotOrmEntity,
        BotDocumentOrmEntity,
        BotDocumentRevisionOrmEntity,
        BotMemoryFactOrmEntity,
        BotMemoryDreamOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    bots = new BotRepository(
      dataSource.getRepository(BotOrmEntity),
      new BotMapper(),
      new BotDocumentMapper(),
      new BotSkillMapper(),
      new BotCopyRegistry(),
      new OutboxService(dataSource),
    );
    memory = new BotMemoryFactRepository(
      dataSource.getRepository(BotMemoryFactOrmEntity),
      dataSource,
      new BotMemoryFactMapper(),
      memoryClears(),
    );
    dreams = new BotMemoryDreamRepository(
      dataSource,
      new OutboxService(dataSource),
      new BotMemoryDreamMapper(),
      new BotMemoryRewriteRepository(),
      chatState,
      systemClock,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    userId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  async function createBot(): Promise<BotEntity> {
    const created = BotEntity.createNew({
      organizationId,
      createdByUserId: userId,
      name: 'Ada',
      description: '',
      avatarColor: 'mint',
      groupId: null,
      homeHostId: null,
      provider: 'anthropic',
    });
    const docs = (['soul', 'instructions'] as const).map((name) =>
      BotDocumentEntity.initial(
        {
          organizationId,
          botId: created.id,
          name,
          content: '',
          actor: userActor(userId),
        },
        new Date(),
      ),
    );
    expect(await bots.insert(created, docs)).toBe('saved');
    return created;
  }

  async function remember(owner: BotEntity, content: string, actor: BotActor = bot) {
    const fact = BotMemoryFactEntity.createNew({
      organizationId,
      botId: owner.id,
      content,
      actor,
      tier: 'log',
    });
    expect(await memory.insert(fact, BOT_MEMORY_FACTS_MAX, true)).toBe('inserted');
    return fact;
  }

  const contents = async (owner: BotEntity) =>
    (await memory.findAllForTurn(organizationId, owner.id)).map((fact) => fact.content).sort();

  async function ownFacts(owner: BotEntity) {
    const facts = await memory.findAllForTurn(organizationId, owner.id);
    return facts
      .filter((fact) => fact.source === 'bot')
      .map((fact) => ({ id: fact.id, updatedAt: fact.updatedAt }));
  }

  const ownerScope = (): AccessScope => ({
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });

  function dreamOf(owner: BotEntity, read: DreamWrite['read']): DreamWrite {
    return {
      id: randomUUID(),
      organizationId,
      botId: owner.id,
      read,
      facts: [
        {
          content: 'Ana prefers squash merges.',
          tier: 'profile',
          scope: 'person',
          createdAt: new Date('2026-10-20T00:00:00Z'),
          keeps: null,
        },
      ],
      note: 'Merged two.',
    };
  }

  it("replaces the bot's own facts, keeps the person's, and dates what it wrote", async () => {
    const ada = await createBot();
    await remember(ada, 'Ana likes squash merges');
    await remember(ada, 'squash merges, said Ana');
    await remember(ada, 'Call me Ana', userActor(userId));

    expect(await dreams.weigh(organizationId, ada.id)).toEqual({
      rewritable: 2,
      writesSince: 3,
      lastDreamAt: null,
    });
    const dream = dreamOf(ada, await ownFacts(ada));
    expect(await dreams.apply(dream, BOT_MEMORY_FACTS_MAX)).toBe('applied');

    const facts = await memory.findAllForTurn(organizationId, ada.id);
    expect(facts.map((fact) => fact.content).sort()).toEqual([
      'Ana prefers squash merges.',
      'Call me Ana',
    ]);
    const written = facts.find((fact) => fact.source === 'bot');
    expect(written).toMatchObject({ tier: 'profile', scope: 'person' });
    expect(written?.createdAt).toEqual(new Date('2026-10-20T00:00:00Z'));
    const { latest } = await dreams.findState(organizationId, ada.id);
    expect(latest).toMatchObject({ id: dream.id, factsBefore: 2, factsAfter: 1, undoneAt: null });
    expect(await dreams.weigh(organizationId, ada.id)).toMatchObject({
      rewritable: 1,
      writesSince: 0,
    });
  });

  // What breaks this: a tidy-up, or its undo, that sends the lines a person
  // put somewhere back to where their dates are, gives one it left alone a new
  // id, or lifts what it rewrote over newer lines.
  it('leaves a line it kept as it was, places the rest by date, and undoes both', async () => {
    const ada = await createBot();
    const low = await remember(ada, 'Low');
    await remember(ada, 'High');
    await dataSource.query('UPDATE bot_memory_fact SET position = position + 100 WHERE id = $1', [
      low.id,
    ]);
    const document = async () =>
      (await memory.findPageForBot(ownerScope(), ada.id, 'placed', { limit: 50 })).items;
    const lines = async () => (await document()).map((fact) => fact.content);
    const before = await document();
    expect(await lines()).toEqual(['Low', 'High']);
    const line = { tier: 'log', scope: 'bot', createdAt: low.createdAt, keeps: null } as const;
    const day = new Date('2026-10-20T00:00:00Z');
    const dream: DreamWrite = {
      ...dreamOf(ada, await ownFacts(ada)),
      facts: [
        { ...line, content: 'Old, in other words', createdAt: day },
        { ...line, content: 'As old', createdAt: day },
        { ...line, content: 'Low', keeps: low.id, createdAt: day },
      ],
    };
    await remember(ada, 'Mine', userActor(userId));
    expect(await dreams.apply(dream, BOT_MEMORY_FACTS_MAX)).toBe('applied');
    expect(await lines()).toEqual(['Low', 'Mine', 'Old, in other words', 'As old']);
    expect((await document())[0]).toMatchObject({
      id: low.id,
      createdAt: day,
      updatedAt: before[0].updatedAt,
    });

    await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX);
    expect(await lines()).toEqual(['Low', 'Mine', 'High']);
  });

  // What breaks this: an undo that takes back what the person did to a line the dream never changed.
  it('leaves a line it kept where the person has moved it since, when undone', async () => {
    const ada = await createBot();
    const [kept, other] = [await remember(ada, 'Kept'), await remember(ada, 'Other')];
    // The database stamps the date, so the one to come back to is the stored one.
    const stored = (await memory.findOneById(ownerScope(), ada.id, kept.id)).unwrap();
    const dream = dreamOf(ada, await ownFacts(ada));
    const day = new Date('2026-10-20T00:00:00Z');
    const facts = [
      { content: 'Kept', tier: 'log', scope: 'bot', createdAt: day, keeps: kept.id },
    ] as const;
    expect(await dreams.apply({ ...dream, facts }, BOT_MEMORY_FACTS_MAX)).toBe('applied');
    const moved = (await memory.findOneById(ownerScope(), ada.id, kept.id)).unwrap();
    moved.edit({ tier: 'profile' }, userActor(userId), new Date());
    expect(await memory.save(moved)).toBe('saved');
    await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX);
    const back = await memory.findAll(ownerScope(), ada.id);
    expect(back.map(({ id, tier }) => [id, tier])).toEqual([
      [other.id, 'log'],
      [kept.id, 'profile'],
    ]);
    expect(back[1].createdAt).toEqual(stored.createdAt);
  });

  it('undoes a dream from before facts had a place, each where its date puts it', async () => {
    const ada = await createBot();
    for (const content of ['one', 'two', 'three']) await remember(ada, content);
    // Facts of one instant, as an earlier dream dates two it drew from one.
    await dataSource.query('UPDATE bot_memory_fact SET "createdAt" = $2 WHERE "botId" = $1', [
      ada.id,
      new Date('2026-10-20T00:00:00Z'),
    ]);
    const before = (await memory.findAll(ownerScope(), ada.id)).map((fact) => fact.id);
    expect(await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    await dataSource.query(
      `UPDATE bot_memory_dream SET snapshot =
         (SELECT jsonb_agg(fact - 'position' ORDER BY nth)
            FROM jsonb_array_elements(snapshot) WITH ORDINALITY AS kept(fact, nth))
        WHERE "botId" = $1`,
      [ada.id],
    );
    await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX);
    const { items } = await memory.findPageForBot(ownerScope(), ada.id, 'placed', { limit: 50 });
    expect(items.map((fact) => fact.id)).toEqual(before);
    const places: { position: string }[] = await dataSource.query(
      'SELECT DISTINCT position FROM bot_memory_fact WHERE "botId" = $1',
      [ada.id],
    );
    expect(places).toHaveLength(3);
  });

  it('writes nothing when the bot saved after the dream read its memory', async () => {
    const ada = await createBot();
    await remember(ada, 'one');
    const read = await ownFacts(ada);
    await remember(ada, 'two, learned meanwhile');

    expect(await dreams.apply(dreamOf(ada, read), BOT_MEMORY_FACTS_MAX)).toBe('changed');
    expect(await contents(ada)).toEqual(['one', 'two, learned meanwhile']);
    expect((await dreams.findState(organizationId, ada.id)).latest).toBeNull();
  });

  it('undoes once: the old facts come back, and what the bot saved since stays', async () => {
    const ada = await createBot();
    await remember(ada, 'one');
    await remember(ada, 'two');
    const kept = (await memory.findAllForTurn(organizationId, ada.id)).find(
      (fact) => fact.content === 'one',
    );
    expect(await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    await remember(ada, 'three, after the dream');

    const undone = await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX);
    expect(undone?.undoneAt).toBeInstanceOf(Date);
    expect(await contents(ada)).toEqual(['one', 'three, after the dream', 'two']);
    const back = (await memory.findAllForTurn(organizationId, ada.id)).find(
      (fact) => fact.content === 'one',
    );
    expect(back?.id).toBe(kept?.id);
    expect(back?.createdAt).toEqual(kept?.createdAt);

    expect(await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX)).toBeNull();
    expect(await contents(ada)).toEqual(['one', 'three, after the dream', 'two']);
  });

  it('lets the oldest log facts go when an undo would pass the cap', async () => {
    const ada = await createBot();
    await remember(ada, 'oldest');
    await remember(ada, 'older');
    expect(await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    await remember(ada, 'newest');

    await dreams.undo(organizationId, ada.id, 2);
    expect(await contents(ada)).toEqual(['newest', 'older']);
  });

  it('forgets the dream with the memory, so an undo brings nothing cleared back', async () => {
    const ada = await createBot();
    await remember(ada, 'one');
    expect(await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    await memory.clear(ada);

    expect(await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX)).toBeNull();
    expect(await contents(ada)).toEqual([]);
  });

  it('clears and rewrites only the memory it is asked to, whatever ids it is handed', async () => {
    const [ada, grace] = [await createBot(), await createBot()];
    await remember(grace, 'one');
    expect(await dreams.apply(dreamOf(grace, await ownFacts(grace)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    await memory.clear(ada);
    expect((await dreams.findState(organizationId, grace.id)).latest).not.toBeNull();

    const [kept] = await ownFacts(grace);
    const rewrites = new BotMemoryRewriteRepository();
    for (const other of [
      { organizationId, botId: ada.id },
      { organizationId: newId<OrganizationId>(), botId: grace.id },
    ]) {
      await new BotMemoryDreamClearRepository().clearWithin(dataSource.manager, other);
      await rewrites.takeBackWithin(dataSource.manager, other, [kept.id]);
      await rewrites.swapWithin(dataSource.manager, other, [kept.id], []);
      await rewrites.swapWithin(
        dataSource.manager,
        { organizationId, botId: ada.id },
        [kept.id],
        [{ id: kept.id, content: 'x', tier: 'log', scope: 'bot', createdAt: new Date(0) }],
      );
    }
    expect((await dreams.findState(organizationId, grace.id)).latest).not.toBeNull();
    expect(await contents(grace)).toEqual(['Ana prefers squash merges.']);
    expect((await memory.findAll(ownerScope(), grace.id))[0].createdAt).not.toEqual(new Date(0));
  });

  it('puts a fact back as it was: its tier, whom it is about, and when it was written and edited', async () => {
    const ada = await createBot();
    const fact = await remember(ada, 'Ana works from Madrid');
    // One put between others many times over: more digits than a JavaScript number holds.
    const place = '1798727065.31912345678901234567890123';
    await dataSource.query(
      `UPDATE bot_memory_fact SET tier = 'profile', scope = 'person',
              "createdAt" = '2026-10-01T08:00:00Z', "updatedAt" = '2026-10-02T09:00:00Z',
              position = $2::numeric
        WHERE id = $1`,
      [fact.id, place],
    );
    const [before] = await memory.findAllForTurn(organizationId, ada.id);
    await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX);
    await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX);

    const [back] = await memory.findAllForTurn(organizationId, ada.id);
    expect(back).toMatchObject({ tier: 'profile', scope: 'person' });
    expect([back.id, back.createdAt, back.updatedAt]).toEqual([
      before.id,
      before.createdAt,
      before.updatedAt,
    ]);
    expect(
      await dataSource.query('SELECT position::text AS place FROM bot_memory_fact WHERE id = $1', [
        fact.id,
      ]),
    ).toEqual([{ place }]);
  });

  it('makes room only with the bot’s own log facts, never its profile or another bot’s', async () => {
    const [ada, grace] = [await createBot(), await createBot()];
    await remember(grace, 'hers, the oldest');
    const profile = await remember(ada, 'profile, older than the logs');
    await dataSource.query(`UPDATE bot_memory_fact SET tier = 'profile' WHERE id = $1`, [
      profile.id,
    ]);
    await remember(ada, 'log one');
    await remember(ada, 'log two');

    const rewrites = new BotMemoryRewriteRepository();
    // Two over: the count is Ada's three, not the workspace's four.
    await rewrites.trimWithin(dataSource.manager, { organizationId, botId: ada.id }, 2);
    expect(await contents(ada)).toEqual(['log two', 'profile, older than the logs']);
    await rewrites.trimWithin(dataSource.manager, { organizationId, botId: ada.id }, 0);
    expect(await contents(ada)).toEqual(['profile, older than the logs']);
    expect(await contents(grace)).toEqual(['hers, the oldest']);
  });

  it('answers missing for a bot that is gone; a Tidy now is pending until its job settles', async () => {
    const ada = await createBot();
    const gone = { ...dreamOf(ada, []), botId: newId<BotId>() };
    expect(await dreams.apply(gone, BOT_MEMORY_FACTS_MAX)).toBe('missing');

    await dreams.requestDream(organizationId, ada.id, null);
    expect(await dreams.findState(organizationId, ada.id)).toEqual({ latest: null, pending: true });
    const staged: { topic: string; payload: unknown }[] = await dataSource.query(
      `SELECT topic, payload FROM outbox_message WHERE "aggregateId" = $1`,
      [ada.id],
    );
    expect(staged).toEqual([
      { topic: 'bot-dreams', payload: { organizationId, botId: ada.id, force: true } },
    ]);
    await dreams.settle(organizationId, ada.id);
    expect((await dreams.findState(organizationId, ada.id)).pending).toBe(false);
  });

  it('refuses the swap when the owner edited a fact after the dream read it', async () => {
    const ada = await createBot();
    const fact = await remember(ada, 'one');
    const read = await ownFacts(ada);
    fact.edit({ content: 'one, as the owner put it' }, userActor(userId), new Date());
    expect(await memory.save(fact)).toBe('saved');

    expect(await dreams.apply(dreamOf(ada, read), BOT_MEMORY_FACTS_MAX)).toBe('changed');
    expect(await contents(ada)).toEqual(['one, as the owner put it']);
  });

  it("keeps on undo a dreamed fact the owner edited since, and never trims the owner's own", async () => {
    const ada = await createBot();
    await remember(ada, 'one');
    await remember(ada, 'Call me Ana', userActor(userId));
    expect(await dreams.apply(dreamOf(ada, await ownFacts(ada)), BOT_MEMORY_FACTS_MAX)).toBe(
      'applied',
    );
    const dreamed = (await memory.findAllForTurn(organizationId, ada.id)).find(
      (fact) => fact.source === 'bot',
    );
    dreamed?.edit({ content: 'Ana squashes, she said so herself' }, userActor(userId), new Date());
    if (dreamed) expect(await memory.save(dreamed)).toBe('saved');

    await dreams.undo(organizationId, ada.id, 2);
    expect(await contents(ada)).toEqual(['Ana squashes, she said so herself', 'Call me Ana']);
  });

  it('claims the day when the trigger stages a dream, so a second turn stages none', async () => {
    const ada = await createBot();
    await remember(ada, 'one');
    const day = Duration.days(1).toMilliseconds();

    expect(await dreams.stageDream(organizationId, ada.id, day, null)).toBe(true);
    expect(await dreams.stageDream(organizationId, ada.id, day, null)).toBe(false);
    const weight = await dreams.weigh(organizationId, ada.id);
    expect(weight.lastDreamAt).toBeInstanceOf(Date);
    expect(weight.writesSince).toBe(1);
    expect((await dreams.findState(organizationId, ada.id)).latest).toBeNull();
    expect(await dreams.undo(organizationId, ada.id, BOT_MEMORY_FACTS_MAX)).toBeNull();
    const staged: unknown[] = await dataSource.query(
      `SELECT 1 FROM outbox_message WHERE "aggregateId" = $1 AND topic = 'bot-dreams'`,
      [ada.id],
    );
    expect(staged).toHaveLength(1);
    expect(await dreams.stageDream(organizationId, ada.id, 0, null)).toBe(true);
  });

  it('claims the curator’s day on the bot, apart from the dream’s, so a second turn stages none', async () => {
    const [ada, grace] = [await createBot(), await createBot()];
    const day = Duration.days(1).toMilliseconds();
    const timing = { intervalMs: day, delayMs: Duration.minutes(30).toMilliseconds() };
    const due = (intervalMs = day) => dreams.isCurationDue(organizationId, ada.id, intervalMs);

    // Asking claims nothing; the staging does, and the answer follows it.
    expect([await due(), await due()]).toEqual([true, true]);
    expect(await dreams.isCurationDue(newId(), ada.id, day)).toBe(false);
    expect(await dreams.stageCuration(organizationId, ada.id, timing, null)).toBe(true);
    expect([await due(), await due(0)]).toEqual([false, true]);
    // Another bot's day is its own.
    expect(await dreams.isCurationDue(organizationId, grace.id, day)).toBe(true);
    expect(await dreams.stageCuration(organizationId, grace.id, timing, null)).toBe(true);
    expect(await dreams.stageCuration(organizationId, ada.id, timing, null)).toBe(false);
    const staged: { eventName: string; availableAt: Date }[] = await dataSource.query(
      `SELECT "eventName", "availableAt" FROM outbox_message WHERE "aggregateId" = $1 AND topic = 'bot-dreams'`,
      [ada.id],
    );
    expect(staged.map((row) => row.eventName)).toEqual(['curate-bot-skills']);
    expect(new Date(staged[0].availableAt).getTime()).toBeGreaterThan(
      systemClock.now().add(Duration.minutes(20)).toEpochMilliseconds(),
    );
    // The dream's day and its count of memory writes are untouched.
    expect((await dreams.weigh(organizationId, ada.id)).lastDreamAt).toBeNull();
    expect(await dreams.stageDream(organizationId, ada.id, day, null)).toBe(true);
    expect(await dreams.stageCuration(organizationId, newId(), timing, null)).toBe(false);
  });
});
