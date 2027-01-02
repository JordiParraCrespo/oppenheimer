import { randomUUID } from 'node:crypto';
import { systemClock } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { Session } from '../../auth/database/session.orm-entity';
import { AccountSessionRepository } from '../database/account-session.repository';

/**
 * The sign-ins an administrator is shown for an account, on Postgres: that
 * account's live ones, every one of them once over the pages, and never a
 * token, which would be the session itself. Who may ask is
 * `admin-auth.gateway.spec.ts`.
 */
describe('AccountSessionRepository (integration)', () => {
  const TIED = '2026-11-01T10:00:00.000Z';

  let dataSource: DataSource;
  let sessions: AccountSessionRepository;

  beforeAll(async () => {
    const { url } = await createTestDatabase();
    dataSource = await new DataSource({ type: 'postgres', url, entities: [Session] }).initialize();
    sessions = new AccountSessionRepository(dataSource.getRepository(Session), systemClock);
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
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

  async function signIn(userId: UserId, lasts: string): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "session" ("id", "userId", "token", "expiresAt", "createdAt")
       VALUES ($1, $2, $3, now() + $4::interval, $5)`,
      [id, userId, `token-${id}`, lasts, TIED],
    );
    return id;
  }

  it('walks the account’s live sign-ins once each, leaving out expired ones and other people’s', async () => {
    const userId = await seedUser();
    const live = await Promise.all([1, 2, 3].map(() => signIn(userId, '1 day')));
    await signIn(userId, '-1 minute');
    await signIn(await seedUser(), '1 day');

    // Signed in at one instant, so only the id orders them.
    const first = await sessions.findLivePage(userId, { limit: 2 });
    const second = await sessions.findLivePage(userId, {
      limit: 2,
      after: first.next ?? undefined,
    });

    expect([...first.items, ...second.items].map((session) => session.id)).toEqual(
      live.sort().reverse(),
    );
    expect([first.total, second.total]).toEqual([3, 3]);
    expect(second.next).toBeNull();
    expect(JSON.stringify(first.items)).not.toContain('token-');
  });
});
