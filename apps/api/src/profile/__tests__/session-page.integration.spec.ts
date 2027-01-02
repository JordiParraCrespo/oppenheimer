import { randomUUID } from 'node:crypto';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { Session } from '../../auth/database/session.orm-entity';
import { SessionRepository } from '../database/session.repository';

/**
 * A person's own devices, a page at a time, on Postgres: only theirs, only the
 * ones that can still sign in, and never the bridge an API token or OAuth client
 * goes through. The order is the sign-in's, which no request moves. The whole
 * list and one session by id are `session.repository.spec.ts`.
 */
describe('SessionRepository.findActivePage (integration)', () => {
  const NOW = Time.fromDate(new Date('2027-01-01T12:00:00.000Z'));
  const hoursFromNow = (hours: number) => NOW.add(Duration.hours(hours)).toDate();

  let dataSource: DataSource;
  let sessions: SessionRepository;
  let userId: UserId;

  beforeAll(async () => {
    const { url } = await createTestDatabase();
    dataSource = await new DataSource({ type: 'postgres', url, entities: [Session] }).initialize();
    sessions = new SessionRepository(dataSource.getRepository(Session), new FakeClock(NOW));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    userId = await seedUser();
  });

  async function seedUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ada', $2, 'Ada', 'L')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  async function signIn(
    of: UserId,
    row: { signedInAt?: Date; seenAt?: Date; expiresAt?: Date; delegated?: boolean } = {},
  ): Promise<string> {
    const id = randomUUID();
    const signedInAt = row.signedInAt ?? hoursFromNow(-1);
    await dataSource.query(
      `INSERT INTO "session"
         ("id", "userId", "token", "createdAt", "updatedAt", "expiresAt", "delegated")
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        of,
        `token-${id}`,
        signedInAt,
        row.seenAt ?? signedInAt,
        row.expiresAt ?? hoursFromNow(1),
        row.delegated ?? false,
      ],
    );
    return id;
  }

  const idsOf = (page: { items: { id: string }[] }) => page.items.map(({ id }) => id);

  it('reads only the person’s own live devices, and counts no other', async () => {
    const laptop = await signIn(userId);
    await signIn(await seedUser());
    await signIn(userId, { delegated: true });
    await signIn(userId, { expiresAt: hoursFromNow(-1) });
    // It expires at this very instant, so it signs nobody in.
    await signIn(userId, { expiresAt: hoursFromNow(0) });

    const page = await sessions.findActivePage(userId, { limit: 10 });

    expect(idsOf(page)).toEqual([laptop]);
    expect(page).toMatchObject({ total: 1, next: null });
  });

  // What breaks this: a page ordered by the last-seen instant, which every request moves.
  it('walks newest sign-in first, each device once, though one is used between two pages', async () => {
    const oldest = await signIn(userId, { signedInAt: hoursFromNow(-3), seenAt: hoursFromNow(0) });
    const middle = await signIn(userId, { signedInAt: hoursFromNow(-2) });
    const newest = await signIn(userId, { signedInAt: hoursFromNow(-1) });

    const first = await sessions.findActivePage(userId, { limit: 2 });
    await dataSource.query(`UPDATE "session" SET "updatedAt" = $2 WHERE "id" = $1`, [
      middle,
      hoursFromNow(0),
    ]);
    const second = await sessions.findActivePage(userId, {
      limit: 2,
      after: first.next ?? undefined,
    });

    expect([idsOf(first), idsOf(second)]).toEqual([[newest, middle], [oldest]]);
    expect([first.total, second.total]).toEqual([3, 3]);
    expect(second.next).toBeNull();
  });

  it('walks devices signed in at one instant by their id, each once', async () => {
    const tied = [await signIn(userId), await signIn(userId), await signIn(userId)];

    const first = await sessions.findActivePage(userId, { limit: 2 });
    const second = await sessions.findActivePage(userId, {
      limit: 2,
      after: first.next ?? undefined,
    });

    expect([...idsOf(first), ...idsOf(second)]).toEqual(tied.sort().reverse());
  });
});
