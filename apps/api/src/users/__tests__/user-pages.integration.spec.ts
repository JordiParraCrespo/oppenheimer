import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { UserMapper } from '../database/user.mapper';
import { UserOrmEntity } from '../database/user.orm-entity';
import { UserRepository } from '../database/user.repository';
import type { FindUsersParams } from '../database/user.repository.port';

/**
 * `UserRepository.findUsers` pages a total order: newest first, then the id,
 * descending, for rows created at the same instant. Without the id, rows that
 * tie on `createdAt` come back in whatever order a plan reads them, and the
 * same row can land on two pages while another lands on none.
 *
 * The proof does not wait for Postgres to produce that overlap. It seeds 1,000
 * users at one timestamp in ascending id order, so their heap order is the
 * opposite of the one the pages owe, and asserts that every page is exactly
 * its slice of `createdAt DESC, id DESC`: no plan that ignores the id can
 * answer that by luck. Filters, search and the total are walked the same way.
 */
describe('UserRepository.findUsers pages (integration)', () => {
  const TIED = 1000;
  const NEWER = 7;
  const PAGE = 50;
  const tiedAt = '2026-01-01T00:00:00.000Z';
  const newerAt = '2026-02-01T00:00:00.000Z';

  let dataSource: DataSource;
  let users: UserRepository;

  /** A deterministic uuid per index, so the expected order is computable. */
  const idOf = (i: number) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`;

  interface Seeded {
    id: string;
    createdAt: string;
    role: 'admin' | 'user';
    firstName: string;
  }
  const seeded: Seeded[] = [];

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({ type: 'postgres', url: db.url, entities: [UserOrmEntity] });
    await dataSource.initialize();
    users = new UserRepository(
      dataSource.getRepository(UserOrmEntity),
      new UserMapper(),
      outboxServiceFake(),
    );

    const rows: Seeded[] = [];
    for (let i = 1; i <= TIED; i++) {
      rows.push({
        id: idOf(i),
        createdAt: tiedAt,
        role: i % 3 === 0 ? 'admin' : 'user',
        firstName: i % 5 === 0 ? `Needle${i}` : `Ada${i}`,
      });
    }
    for (let i = 1; i <= NEWER; i++) {
      rows.push({
        id: idOf(TIED + i),
        createdAt: newerAt,
        role: i % 3 === 0 ? 'admin' : 'user',
        firstName: `Needle${TIED + i}`,
      });
    }
    seeded.push(...rows);

    // Ascending ids, one statement: the heap holds the tied rows in the
    // reverse of the order the pages owe.
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName", "role", "createdAt", "updatedAt")
       SELECT r.id, r."firstName" || ' Lovelace', 'user' || r.n || '@example.com', r."firstName",
              'Lovelace', r.role, r."createdAt", r."createdAt"
         FROM jsonb_to_recordset($1::jsonb)
              AS r(n int, id uuid, "firstName" varchar, role varchar, "createdAt" timestamptz)
        ORDER BY r.id ASC`,
      [JSON.stringify(rows.map((row, index) => ({ ...row, n: index + 1 })))],
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  /** The ids the filter selects, in the order the pages owe them. */
  function expectedOrder(keep: (row: Seeded) => boolean): string[] {
    return seeded
      .filter(keep)
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? b.id.localeCompare(a.id)
          : b.createdAt.localeCompare(a.createdAt),
      )
      .map((row) => row.id);
  }

  /** Every page of 50, one past the last, as ids, with the total each reported. */
  async function walk(filter: Omit<FindUsersParams, 'page' | 'limit'>) {
    const pages: string[][] = [];
    const counts: number[] = [];
    for (let page = 1; ; page++) {
      const result = await users.findUsers({ ...filter, page, limit: PAGE });
      pages.push(result.data.map((user) => user.id));
      counts.push(result.count);
      if (result.data.length === 0) break;
    }
    return { pages, counts };
  }

  function expectExactTraversal(walked: Awaited<ReturnType<typeof walk>>, expected: string[]) {
    const { pages, counts } = walked;
    expect(new Set(counts)).toEqual(new Set([expected.length]));
    expect(pages).toHaveLength(Math.ceil(expected.length / PAGE) + 1);
    pages.forEach((ids, index) => {
      expect(ids).toEqual(expected.slice(index * PAGE, (index + 1) * PAGE));
    });

    const all = pages.flat();
    expect(all).toHaveLength(expected.length);
    expect(new Set(all).size).toBe(expected.length);
    expect(new Set(all)).toEqual(new Set(expected));
  }

  it('lists every user exactly once, newest first, then by id descending within a tie', async () => {
    const expected = expectedOrder(() => true);
    expect(expected).toHaveLength(TIED + NEWER);

    expectExactTraversal(await walk({}), expected);
  });

  it('keeps the role filter a total order across its pages', async () => {
    expectExactTraversal(
      await walk({ role: 'admin' }),
      expectedOrder((row) => row.role === 'admin'),
    );
  });

  it('keeps search, alone and with the role filter, a total order across its pages', async () => {
    const matches = (row: Seeded) => row.firstName.startsWith('Needle');

    expectExactTraversal(await walk({ search: 'needle' }), expectedOrder(matches));
    expectExactTraversal(
      await walk({ search: 'needle', role: 'admin' }),
      expectedOrder((row) => matches(row) && row.role === 'admin'),
    );
  });
});
