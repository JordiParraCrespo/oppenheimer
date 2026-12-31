import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { InboxMarkMapper } from '../database/inbox-mark.mapper';
import { InboxMarkOrmEntity } from '../database/inbox-mark.orm-entity';
import { InboxMarkRepository } from '../database/inbox-mark.repository';

/**
 * What `GET /v1/inbox/marks` answers today, pinned before it is paged, so
 * the change that pages it shows what it changed. The route is a history
 * cut: the newest `INBOX_MARKS_MAX` marks that still hold, ordered by
 * `updatedAt` then `id`, both descending. These cases hold the parts a page
 * must keep: the order is total even when the clock ties, so a keyset cursor
 * on `(updatedAt, id)` neither skips nor repeats a row; the cut falls inside
 * a tie by id; and an ended snooze is filtered before the cut, so it never
 * takes a live mark's place. That a mark past the cut is still found by key
 * is `inbox.integration.spec.ts`.
 */
describe('inbox marks list contract (integration)', () => {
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
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    userId = newId();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  /** Rows written straight to the table, so their `updatedAt` is the test's to choose. */
  async function insertMarks(
    rows: { itemKey: string; mark: string; until?: string; updatedAt: string }[],
  ): Promise<void> {
    for (const row of rows) {
      await dataSource.query(
        `INSERT INTO inbox_mark ("organizationId", "userId", "itemKey", mark, until, "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [organizationId, userId, row.itemKey, row.mark, row.until ?? null, row.updatedAt],
      );
    }
  }

  async function idsNewestFirst(): Promise<string[]> {
    const rows: { id: string }[] = await dataSource.query(
      `SELECT id FROM inbox_mark WHERE "userId" = $1 ORDER BY "updatedAt" DESC, id DESC`,
      [userId],
    );
    return rows.map((row) => row.id);
  }

  it('cuts a tie on updatedAt by id, so the order is total and a keyset on (updatedAt, id) is stable', async () => {
    const tied = '2026-01-01T00:00:00.000Z';
    await insertMarks(
      Array.from({ length: 5 }, (_, index) => ({
        itemKey: `run:tied-${index}`,
        mark: 'done',
        updatedAt: tied,
      })),
    );
    const expected = await idsNewestFirst();

    const firstThree = await marks.findInForce(organizationId, userId, new Date(), 3);
    const all = await marks.findInForce(organizationId, userId, new Date(), 5);

    expect(firstThree.map((m) => m.id)).toEqual(expected.slice(0, 3));
    expect(all.map((m) => m.id)).toEqual(expected);
    // Read again: the same rows in the same order, which a tie left to the
    // planner would not promise.
    expect(
      (await marks.findInForce(organizationId, userId, new Date(), 3)).map((m) => m.id),
    ).toEqual(expected.slice(0, 3));
  });

  it('leaves the marks older than the cut out of the list, newest first up to it', async () => {
    await insertMarks([
      { itemKey: 'run:oldest', mark: 'done', updatedAt: '2026-01-01T00:00:00.000Z' },
      { itemKey: 'run:middle', mark: 'low', updatedAt: '2026-01-02T00:00:00.000Z' },
      { itemKey: 'run:newest', mark: 'deleted', updatedAt: '2026-01-03T00:00:00.000Z' },
    ]);

    const cut = await marks.findInForce(organizationId, userId, new Date(), 2);

    expect(cut.map((m) => m.itemKey)).toEqual(['run:newest', 'run:middle']);
  });

  it('filters an ended snooze before the cut, so it never takes a live mark’s place', async () => {
    await insertMarks([
      { itemKey: 'run:live', mark: 'done', updatedAt: '2026-01-01T00:00:00.000Z' },
      ...Array.from({ length: 3 }, (_, index) => ({
        itemKey: `run:ended-${index}`,
        mark: 'snoozed',
        until: '2026-01-05T00:00:00.000Z',
        updatedAt: `2026-01-0${index + 2}T00:00:00.000Z`,
      })),
    ]);

    const listed = await marks.findInForce(
      organizationId,
      userId,
      new Date('2026-02-01T00:00:00.000Z'),
      1,
    );

    expect(listed.map((m) => m.itemKey)).toEqual(['run:live']);
  });
});
