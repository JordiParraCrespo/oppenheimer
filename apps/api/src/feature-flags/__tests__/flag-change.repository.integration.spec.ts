import { randomUUID } from 'node:crypto';
import { Duration, Time } from '@oppenheimer/backend-core';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { FlagChangeOrmEntity } from '../database/flag-change.orm-entity';
import { FlagChangeRepository } from '../database/flag-change.repository';
import type { FlagChangeRecord } from '../database/flag-change.repository.port';

/**
 * `FlagChangeRepository.find` against the migrated schema: paging the history
 * must visit every row of the filtered subject exactly once, in a fixed order,
 * even when changes share a `createdAt` (one request that toggles a flag and
 * edits a segment, or a backfill). Ordering by `createdAt` alone lets Postgres
 * return tied rows in any order per page, so a row repeats on one page and is
 * skipped on the next.
 */
describe('FlagChangeRepository (integration)', () => {
  let dataSource: DataSource;
  let changes: FlagChangeRepository;

  const tiedAt = new Date('2026-06-01T12:00:00.000Z');
  const change = (subjectKey: string, createdAt: Date): FlagChangeRecord => ({
    id: randomUUID(),
    subjectType: 'flag',
    subjectKey,
    action: 'toggled',
    actorId: null,
    comment: null,
    before: { enabled: false },
    after: { enabled: true },
    createdAt,
  });

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({ type: 'postgres', url: db.url, entities: [FlagChangeOrmEntity] });
    await dataSource.initialize();
    changes = new FlagChangeRepository(dataSource.getRepository(FlagChangeOrmEntity));
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('pages a subject whose changes share a timestamp without repeating or skipping one', async () => {
    const newer = change('kill_switch', Time.fromDate(tiedAt).add(Duration.seconds(1)).toDate());
    const tied = Array.from({ length: 7 }, () => change('kill_switch', tiedAt)).sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const older = change(
      'kill_switch',
      Time.fromDate(tiedAt).subtract(Duration.seconds(1)).toDate(),
    );
    const otherSubject = Array.from({ length: 5 }, () => change('other_flag', tiedAt));
    // Neither ascending nor descending by id, and the other subject between
    // them, so neither a forward nor a backward scan of the index lands on
    // the order the pages owe by accident.
    const inserted = [3, 0, 5, 1, 6, 2, 4].flatMap((i, n) => [
      tied[i] as FlagChangeRecord,
      ...(otherSubject[n] ? [otherSubject[n]] : []),
    ]);
    for (const record of [older, ...inserted, newer]) await changes.record(record);

    const pages = [];
    for (let page = 1; page <= 4; page++) {
      pages.push(
        await changes.find({ subjectType: 'flag', subjectKey: 'kill_switch', page, limit: 3 }),
      );
    }

    const expected = [newer, ...[...tied].reverse(), older].map((record) => record.id);
    expect(pages.flatMap((page) => page.data.map((record) => record.id))).toEqual(expected);
    expect(pages.map((page) => page.count)).toEqual([9, 9, 9, 9]);
    expect(pages.map((page) => page.data.length)).toEqual([3, 3, 3, 0]);
    expect(pages[0]?.data[0]).toEqual(newer);
  });
});
