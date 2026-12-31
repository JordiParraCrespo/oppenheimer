import { randomUUID } from 'node:crypto';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { InboxMarkMapper } from '../database/inbox-mark.mapper';
import { InboxMarkOrmEntity } from '../database/inbox-mark.orm-entity';
import { InboxMarkRepository } from '../database/inbox-mark.repository';
import { InboxMarkEntity, type InboxMarkProps } from '../domain/inbox-mark.entity';

/**
 * A person's Inbox marks against a real Postgres: one row
 * per person, workspace and occurrence however many puts race, a put that
 * replaces the mark in place, the read that leaves out an ended snooze and
 * everyone else's marks, the table's own rules, an idempotent delete, the
 * event each write stages, and the cascade from the person and the
 * workspace. The schema is the migrations'.
 */
describe('inbox marks (integration)', () => {
  let dataSource: DataSource;
  let marks: InboxMarkRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [InboxMarkOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
    marks = new InboxMarkRepository(
      dataSource.getRepository(InboxMarkOrmEntity),
      new InboxMarkMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = await insertOrganization();
    userId = await insertUser();
  });

  async function insertOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id.slice(0, 8)}`],
    );
    return id;
  }

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  const NOW = new Date();
  const inAnHour = () => systemClock.now().add(Duration.hours(1)).toDate();

  function mark(overrides: Partial<InboxMarkProps> = {}, now = NOW) {
    return InboxMarkEntity.place(
      { organizationId, userId, itemKey: 'approval:ap-1', mark: 'done', until: null, ...overrides },
      now,
    );
  }

  async function staged(itemKey: string): Promise<number> {
    const [{ count }]: { count: string }[] = await dataSource.query(
      `SELECT count(*) FROM outbox_message
       WHERE "eventName" = 'InboxMarkChangedDomainEvent' AND payload->>'userId' = $1
         AND payload->>'itemKey' = $2`,
      [userId, itemKey],
    );
    return Number(count);
  }

  it('keeps one mark per occurrence: a second put replaces it in place, with its own event', async () => {
    await marks.upsert(mark({ mark: 'low' }));
    const firstId = (await marks.findOne(organizationId, userId, 'approval:ap-1')).unwrap().id;
    const until = inAnHour();
    const later = Time.fromDate(NOW).add(Duration.seconds(1)).toDate();
    await marks.upsert(mark({ mark: 'snoozed', until }, later));

    const stored = (await marks.findOne(organizationId, userId, 'approval:ap-1')).unwrap();
    expect(stored).toMatchObject({ id: firstId, mark: 'snoozed', until, updatedAt: later });
    expect(await staged('approval:ap-1')).toBe(2);
  });

  it('lands one row of many racing puts on one occurrence', async () => {
    await Promise.all(
      (['done', 'low', 'deleted', 'done', 'low'] as const).map((value) =>
        marks.upsert(mark({ itemKey: 'run:race', mark: value })),
      ),
    );
    const [{ count }]: { count: string }[] = await dataSource.query(
      `SELECT count(*) FROM inbox_mark WHERE "userId" = $1 AND "itemKey" = 'run:race'`,
      [userId],
    );
    expect(count).toBe('1');
  });

  it("reads the caller's marks that still hold, and nobody else's", async () => {
    await marks.upsert(mark({ itemKey: 'run:done', mark: 'done' }));
    await marks.upsert(mark({ itemKey: 'run:later', mark: 'snoozed', until: inAnHour() }));
    // A snooze that has ended, as a stored one does once its time passes.
    await marks.upsert(
      InboxMarkEntity.create({
        id: randomUUID(),
        props: {
          organizationId,
          userId,
          itemKey: 'run:ended',
          mark: 'snoozed',
          until: systemClock.now().subtract(Duration.minutes(1)).toDate(),
        },
      }),
    );
    const someoneElse = await insertUser();
    await marks.upsert(mark({ userId: someoneElse, itemKey: 'run:theirs' }));
    await marks.upsert(mark({ organizationId: await insertOrganization(), itemKey: 'run:there' }));

    const read = await marks.findInForce(organizationId, userId, new Date(), 100);
    expect(read.map((m) => m.itemKey).sort()).toEqual(['run:done', 'run:later']);
    expect(await marks.findInForce(organizationId, userId, new Date(), 1)).toHaveLength(1);
  });

  it("finds the caller's marks by key, leaving out an ended snooze, unmarked keys and everyone else's", async () => {
    await marks.upsert(mark({ itemKey: 'run:done', mark: 'done' }));
    await marks.upsert(
      InboxMarkEntity.create({
        id: randomUUID(),
        props: {
          organizationId,
          userId,
          itemKey: 'run:ended',
          mark: 'snoozed',
          until: systemClock.now().subtract(Duration.minutes(1)).toDate(),
        },
      }),
    );
    const someoneElse = await insertUser();
    await marks.upsert(mark({ userId: someoneElse, itemKey: 'run:theirs' }));
    await marks.upsert(mark({ organizationId: await insertOrganization(), itemKey: 'run:there' }));

    const found = await marks.findByKeys(
      organizationId,
      userId,
      ['run:done', 'run:ended', 'run:theirs', 'run:there', 'run:never'],
      new Date(),
    );
    expect(found.map((m) => m.itemKey)).toEqual(['run:done']);
    expect(await marks.findByKeys(organizationId, userId, [], new Date())).toEqual([]);
  });

  /**
   * The Inbox read the newest 1000 marks changed, so past 1000 an older
   * `done` dropped out of the read and its item came back. By key, the old
   * mark is found however many were changed after it.
   */
  it('finds a mark by key past the newest 1000 the caller changed', async () => {
    await marks.upsert(mark({ itemKey: 'approval:old', mark: 'done' }));
    await dataSource.query(
      `UPDATE inbox_mark SET "updatedAt" = now() - interval '30 days' WHERE "userId" = $1`,
      [userId],
    );
    const keys = Array.from({ length: 1_001 }, (_, index) => `run:r${index}`);
    await marks.upsertAll(keys.map((itemKey) => mark({ itemKey, mark: 'low' })));

    const latest = await marks.findInForce(organizationId, userId, new Date(), 1_000);
    expect(latest.some((m) => m.itemKey === 'approval:old')).toBe(false);
    const found = await marks.findByKeys(
      organizationId,
      userId,
      ['approval:old', 'run:r0'],
      new Date(),
    );
    expect(found.map((m) => [m.itemKey, m.mark]).sort()).toEqual([
      ['approval:old', 'done'],
      ['run:r0', 'low'],
    ]);
  });

  it('refuses what the table does not hold: an end without a snooze, a snooze without one, an unknown mark', async () => {
    const insert = (value: string, until: Date | null) =>
      dataSource.query(
        `INSERT INTO inbox_mark ("organizationId", "userId", "itemKey", mark, "until")
         VALUES ($1, $2, $3, $4, $5)`,
        [organizationId, userId, `run:${randomUUID()}`, value, until],
      );
    await expect(insert('snoozed', null)).rejects.toMatchObject({
      constraint: 'CHK_inbox_mark_until',
    });
    await expect(insert('done', new Date())).rejects.toMatchObject({
      constraint: 'CHK_inbox_mark_until',
    });
    await expect(insert('archived', null)).rejects.toMatchObject({
      constraint: 'CHK_inbox_mark_mark',
    });
  });

  it('writes a selection in one transaction: one row the table refuses stores none, and clearing touches only the caller', async () => {
    // A person who does not exist: the second row breaks its foreign key.
    const refused = mark({ itemKey: 'run:batch-bad', userId: newId() });
    await expect(marks.upsertAll([mark({ itemKey: 'run:batch-ok' }), refused])).rejects.toThrow();
    expect((await marks.findOne(organizationId, userId, 'run:batch-ok')).isNone()).toBe(true);
    expect(await staged('run:batch-ok')).toBe(0);

    await marks.upsertAll([mark({ itemKey: 'run:batch-a' }), mark({ itemKey: 'run:batch-b' })]);
    expect(await staged('run:batch-a')).toBe(1);
    const someoneElse = await insertUser();
    await marks.upsert(mark({ userId: someoneElse, itemKey: 'run:batch-a' }));

    expect(
      await marks.clear(organizationId, userId, ['run:batch-a', 'run:batch-b', 'run:none']),
    ).toBe(2);
    expect(await staged('run:batch-a')).toBe(2);
    expect(await staged('run:none')).toBe(0);
    expect((await marks.findOne(organizationId, userId, 'run:batch-b')).isNone()).toBe(true);
    expect((await marks.findOne(organizationId, someoneElse, 'run:batch-a')).isSome()).toBe(true);
  });

  it('deletes a mark with its event, and a second delete finds nothing and stages nothing', async () => {
    await marks.upsert(mark({ itemKey: 'run:gone' }));
    const found = (await marks.findOne(organizationId, userId, 'run:gone')).unwrap();
    found.remove();
    expect(await marks.delete(found)).toBe(true);
    expect((await marks.findOne(organizationId, userId, 'run:gone')).isNone()).toBe(true);
    expect(await staged('run:gone')).toBe(2);

    found.remove();
    expect(await marks.delete(found)).toBe(false);
    expect(await staged('run:gone')).toBe(2);
  });

  it('goes with the person and with the workspace', async () => {
    await marks.upsert(mark({ itemKey: 'run:person' }));
    await dataSource.query(`DELETE FROM "user" WHERE id = $1`, [userId]);
    expect((await marks.findOne(organizationId, userId, 'run:person')).isNone()).toBe(true);

    userId = await insertUser();
    await marks.upsert(mark({ itemKey: 'run:workspace' }));
    await dataSource.query(`DELETE FROM "organization" WHERE id = $1`, [organizationId]);
    expect((await marks.findOne(organizationId, userId, 'run:workspace')).isNone()).toBe(true);
  });
});
