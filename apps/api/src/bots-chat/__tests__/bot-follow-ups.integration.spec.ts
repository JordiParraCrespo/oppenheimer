import { randomUUID } from 'node:crypto';
import { Duration, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { type BotId, type OrganizationId, QUEUE_NAMES } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { BotFollowUpMapper } from '../database/bot-follow-up.mapper';
import { BotFollowUpOrmEntity } from '../database/bot-follow-up.orm-entity';
import { BotFollowUpRepository } from '../database/bot-follow-up.repository';
import { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';
import {
  FOLLOW_UP_JOB,
  firstFollowUpJob,
  nextFollowUpJob,
} from '../domain/follow-ups/bot-follow-up.policy';

/**
 * The follow-up table on a real Postgres, through its repository: a promise
 * and its first job commit together, one active row per bot and condition
 * holds when two promises race, a write at a stale version loses and stages
 * nothing, and an ended row is a record the constraints keep consistent.
 * Clearing the chat clears its follow-ups. What the jobs do is
 * `wake-on-follow-up.command-handler.spec.ts`.
 */
describe('bot follow-ups (integration)', () => {
  let dataSource: DataSource;
  let followUps: BotFollowUpRepository;
  let organizationId: OrganizationId;
  let botId: BotId;
  let turnId: string;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [BotFollowUpOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
    followUps = new BotFollowUpRepository(
      dataSource.getRepository(BotFollowUpOrmEntity),
      new OutboxService(dataSource),
      new BotFollowUpMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    botId = newId();
    turnId = randomUUID();
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName") VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId}`],
    );
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
      [botId, organizationId],
    );
    await dataSource.query(
      `INSERT INTO bot_conversation (id, "organizationId", "botId", kind) VALUES ($1, $2, $1, 'console')`,
      [botId, organizationId],
    );
    await dataSource.query(
      `INSERT INTO bot_turn (id, "organizationId", "botId", "conversationId", "requestedByUserId", origin, provider, model)
       VALUES ($1, $2, $3, $3, $4, 'message', 'anthropic', 'claude-sonnet-5-5')`,
      [turnId, organizationId, botId, userId],
    );
  });

  function promise(condition = 'answers 200 with status ok'): BotFollowUpEntity {
    const now = new Date();
    return BotFollowUpEntity.start({
      organizationId,
      botId,
      originTurnId: turnId,
      conversationId: botId,
      target: 'staging.example.com/health',
      condition,
      notify: 'outcome',
      deadlineAt: Time.fromDate(now).add(Duration.hours(3)).toDate(),
      credentialScopes: ['bots:write'],
      timeZone: 'Europe/Madrid',
      now,
    });
  }

  const jobsOf = (followUpId: string) =>
    dataSource.query(
      `SELECT topic, "eventName", payload, "availableAt" FROM outbox_message
        WHERE "aggregateId" = $1 ORDER BY "createdAt", id`,
      [followUpId],
    );

  // What breaks this: a follow-up said to be kept with no job to check it,
  // or a job for a row that was never stored.
  it('stores a promise with its first job, due at its first check', async () => {
    const followUp = promise();
    const job = firstFollowUpJob(followUp, new Date(), null);
    expect(await followUps.start(followUp, job, null)).toEqual({ kind: 'started' });
    const stored = (await followUps.findOne(organizationId, followUp.id)).unwrap();
    expect(stored).toMatchObject({ status: 'active', looks: 0, nextCheckAt: job.at });
    const [staged] = await jobsOf(followUp.id);
    expect(staged).toMatchObject({
      topic: QUEUE_NAMES.BOT_CHECK_BACKS,
      eventName: FOLLOW_UP_JOB,
      payload: { followUpId: followUp.id, step: 0, kind: 'look' },
    });
    expect(new Date(staged.availableAt)).toEqual(job.at);
  });

  // What breaks this: two turns promising "tell me when staging is healthy"
  // at once, each keeping a follow-up that checks and tells the person.
  it('keeps one active follow-up per condition when two promises race, and stages one job', async () => {
    const [a, b] = [promise(), promise()];
    const results = await Promise.all(
      [a, b].map((followUp) =>
        followUps.start(followUp, firstFollowUpJob(followUp, new Date(), null), null),
      ),
    );
    expect(results.map((result) => result.kind).sort()).toEqual(['existing', 'started']);
    const rows = await dataSource.query(
      `SELECT id FROM bot_follow_up WHERE "botId" = $1 AND status = 'active'`,
      [botId],
    );
    expect(rows).toHaveLength(1);
    expect(await jobsOf(a.id)).toHaveLength(rows[0].id === a.id ? 1 : 0);
    expect(await jobsOf(b.id)).toHaveLength(rows[0].id === b.id ? 1 : 0);
  });

  it('keeps another condition, and the same one once the first ended, as rows of their own', async () => {
    const first = promise();
    await followUps.start(first, firstFollowUpJob(first, new Date(), null), null);
    const other = promise('runs version 0.4.2');
    expect(
      (await followUps.start(other, firstFollowUpJob(other, new Date(), null), null)).kind,
    ).toBe('started');
    first.cancel(new Date());
    expect(await followUps.write(first, null, null)).toBe(true);
    const again = promise();
    expect(
      (await followUps.start(again, firstFollowUpJob(again, new Date(), null), null)).kind,
    ).toBe('started');
  });

  // What breaks this: a cancel and a due look both loading the active row,
  // and the look's write putting it back to active with its next job staged.
  it('lets one of two writers at one version win; the loser writes and stages nothing', async () => {
    const followUp = promise();
    await followUps.start(followUp, firstFollowUpJob(followUp, new Date(), null), null);
    const load = async () => (await followUps.findOne(organizationId, followUp.id)).unwrap();
    const [cancel, look] = await Promise.all([load(), load()]);
    cancel.cancel(new Date());
    expect(await followUps.write(cancel, null, null)).toBe(true);
    const next = nextFollowUpJob(look, 0, new Date());
    look.claimLook(next.at);
    expect(await followUps.write(look, next, null)).toBe(false);
    expect((await followUps.findOne(organizationId, followUp.id)).unwrap()).toMatchObject({
      status: 'cancelled',
      looks: 0,
      nextCheckAt: null,
    });
    expect(await jobsOf(followUp.id)).toHaveLength(1);
  });

  it('refuses an ended row with something due, and a deadline past the day', async () => {
    const followUp = promise();
    await followUps.start(followUp, firstFollowUpJob(followUp, new Date(), null), null);
    await expect(
      dataSource.query(
        `UPDATE bot_follow_up SET status = 'completed', "endedAt" = now() WHERE id = $1`,
        [followUp.id],
      ),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_follow_up_status' });
    await expect(
      dataSource.query(
        `UPDATE bot_follow_up SET "deadlineAt" = "createdAt" + interval '2 days' WHERE id = $1`,
        [followUp.id],
      ),
    ).rejects.toMatchObject({ constraint: 'CHK_bot_follow_up_deadline' });
  });

  it('lists the active first, then the newest ended', async () => {
    const ended = promise('first');
    await followUps.start(ended, firstFollowUpJob(ended, new Date(), null), null);
    ended.cancel(new Date());
    await followUps.write(ended, null, null);
    const active = promise('second');
    await followUps.start(active, firstFollowUpJob(active, new Date(), null), null);
    const list = await followUps.findForBot(organizationId, botId, 10);
    expect(list.map((followUp) => [followUp.id, followUp.status])).toEqual([
      [active.id, 'active'],
      [ended.id, 'cancelled'],
    ]);
  });

  // What breaks this: the list read as the 50 newest of any status and
  // filtered for `active` after, so an active follow-up older than 50 that
  // ended is lost, and the count of what the bot watches is wrong.
  it('pages one status newest first: an active follow-up under 55 newer ended ones, and its count', async () => {
    const watched = promise('watched since long ago');
    await followUps.start(watched, firstFollowUpJob(watched, new Date(), null), null);
    const ended: string[] = [];
    for (let index = 0; index < 55; index += 1) {
      const done = promise(`ended ${index}`);
      await followUps.start(done, firstFollowUpJob(done, new Date(), null), null);
      done.cancel(new Date());
      expect(await followUps.write(done, null, null)).toBe(true);
      ended.unshift(done.id);
    }

    const active = await followUps.findPage(organizationId, botId, 'active', 3);
    expect(active.items.map((followUp) => followUp.id)).toEqual([watched.id]);
    expect([active.total, active.next]).toEqual([1, null]);

    const cancelled = await followUps.findPage(organizationId, botId, 'cancelled', 50);
    expect(cancelled.total).toBe(55);
    if (!cancelled.next) throw new Error('A second page is due');
    const rest = await followUps.findPage(organizationId, botId, 'cancelled', 50, cancelled.next);
    expect([...cancelled.items, ...rest.items].map((followUp) => followUp.id)).toEqual(ended);
    expect([rest.items.length, rest.next, rest.total]).toEqual([5, null, 55]);

    const first = await followUps.findPage(organizationId, botId, undefined, 50);
    expect(first.items.map((followUp) => followUp.id)).not.toContain(watched.id);
    if (!first.next) throw new Error('A second page is due');
    const last = await followUps.findPage(organizationId, botId, undefined, 50, first.next);
    expect(last.items.map((followUp) => followUp.id).at(-1)).toBe(watched.id);
    expect(last.total).toBe(56);
  });

  it('clears the follow-ups of a turn whose chat is cleared', async () => {
    const followUp = promise();
    await followUps.start(followUp, firstFollowUpJob(followUp, new Date(), null), null);
    await dataSource.query(`DELETE FROM bot_turn WHERE id = $1`, [turnId]);
    expect((await followUps.findOne(organizationId, followUp.id)).isNone()).toBe(true);
  });
});
