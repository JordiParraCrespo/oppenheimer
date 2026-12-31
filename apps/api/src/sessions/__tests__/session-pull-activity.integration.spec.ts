import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionPullActivityRepository } from '../database/session-pull-activity.repository';
import { WorkSessionEventOrmEntity } from '../database/work-session-event.orm-entity';

/**
 * `SessionPullActivityReader` against the schema the migrations build: the
 * pull requests a workspace's sessions followed in a span, from the log's
 * `pull.watched` entries (a stop is not a follow, another workspace's are not
 * read, two sessions on one pull request are one), and every stop and close a
 * session's log holds, a restart's second stop included, for the review's
 * time to be read from the first.
 */
describe('sessions: pull activity reads (integration)', () => {
  let dataSource: DataSource;
  let reader: SessionPullActivityRepository;

  const organizationId = newId<OrganizationId>();
  const otherOrganizationId = randomUUID();
  const userId = randomUUID();
  const hostId = randomUUID();
  const first = newId<SessionId>();
  const second = newId<SessionId>();
  const others = newId<SessionId>();
  let seq = 0;

  const event = (sessionId: SessionId, kind: string, payload: object, occurredAt: string) => {
    seq += 1;
    return dataSource.query(
      `INSERT INTO "work_session_event"
         ("sessionId", "seq", "idempotencyKey", "source", "kind", "payload", "occurredAt")
       VALUES ($1, $2, $3, 'runner', $4, $5::jsonb, $6)`,
      [sessionId, seq, `run:${seq}`, kind, JSON.stringify(payload), occurredAt],
    );
  };
  const watch = (
    sessionId: SessionId,
    githubRepoId: string,
    number: number,
    at: string,
    on = true,
  ) => event(sessionId, 'pull.watched', { githubRepoId, number, watch: on }, at);

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [WorkSessionEventOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    reader = new SessionPullActivityRepository(dataSource.getRepository(WorkSessionEventOrmEntity));

    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, 'Ana', 'Ana', 'Díaz', false)`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    for (const [organization, sessions] of [
      [organizationId, [first, second]],
      [otherOrganizationId, [others]],
    ] as const) {
      const projectId = randomUUID();
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [organization, `acme-${organization.slice(0, 8)}`],
      );
      await dataSource.query(
        `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', 'web')`,
        [projectId, organization],
      );
      for (const session of sessions) {
        await dataSource.query(
          `INSERT INTO "work_session"
             ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
           VALUES ($1, $2, $3, $4, $5, 'agent', $6, 'claude-code', 'open')`,
          [session, organization, projectId, userId, hostId, `s-${session.slice(0, 8)}`],
        );
      }
    }

    // #7 followed by both sessions: one pull request, its first time.
    await watch(first, '100', 7, '2026-12-04T10:00:00Z');
    await watch(second, '100', 7, '2026-12-04T09:00:00Z');
    // A stop is not a follow.
    await watch(first, '100', 8, '2026-12-04T11:00:00Z', false);
    // Before the span, and on a repository not asked for.
    await watch(first, '100', 9, '2026-12-01T10:00:00Z');
    await watch(first, '200', 1, '2026-12-04T10:00:00Z');
    // Another workspace's session on the same pull request.
    await watch(others, '100', 7, '2026-12-04T08:00:00Z');

    // Stopped, restarted and stopped again, then closed.
    await event(first, 'session.stopped', {}, '2026-12-04T12:00:00Z');
    await event(first, 'session.started', {}, '2026-12-04T13:00:00Z');
    await event(first, 'session.stopped', {}, '2026-12-04T14:00:00Z');
    await event(first, 'session.closed', {}, '2026-12-04T15:00:00Z');
    await event(others, 'session.stopped', {}, '2026-12-04T12:00:00Z');
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  const span = {
    organizationId,
    from: new Date('2026-12-03T00:00:00Z'),
    to: new Date('2026-12-05T00:00:00Z'),
    githubRepoIds: [100],
  };

  it('lists each followed pull request once, at its first follow in the span, for the workspace alone', async () => {
    expect(await reader.followedPulls(span)).toEqual([
      { githubRepoId: 100, number: 7, firstFollowedAt: new Date('2026-12-04T09:00:00Z') },
    ]);
  });

  it('reads nothing for no repository', async () => {
    expect(await reader.followedPulls({ ...span, githubRepoIds: [] })).toEqual([]);
  });

  it('answers every stop and close of the workspace’s sessions asked for, oldest first', async () => {
    const endings = await reader.endings(organizationId, [first, second, others]);

    expect(endings.map((ending) => [ending.sessionId, ending.kind, ending.occurredAt])).toEqual([
      [first, 'session.stopped', new Date('2026-12-04T12:00:00Z')],
      [first, 'session.stopped', new Date('2026-12-04T14:00:00Z')],
      [first, 'session.closed', new Date('2026-12-04T15:00:00Z')],
    ]);
  });

  it('answers when each of the workspace’s sessions asked for was created, and nothing of another’s', async () => {
    await dataSource.query(`UPDATE "work_session" SET "createdAt" = $2 WHERE "id" = $1`, [
      first,
      '2026-12-04T08:30:00Z',
    ]);

    const starts = await reader.starts(organizationId, [first, others]);

    expect(starts).toEqual([{ sessionId: first, createdAt: new Date('2026-12-04T08:30:00Z') }]);
  });
});
