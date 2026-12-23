import { randomUUID } from 'node:crypto';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd';
import type { SessionSortDto } from '@oppenheimer/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import type { CloudRunsPort } from '../../cloud-agents/application/cloud-runs.port';
import { CloudSessionSyncResolver } from '../application/cloud-session-sync.resolver';
import { SessionCheckoutOrmEntity } from '../database/session-checkout.orm-entity';
import { SessionCloudRunOrmEntity } from '../database/session-cloud-run.orm-entity';
import { WorkSessionOrmEntity } from '../database/work-session.orm-entity';
import { WorkSessionRepository } from '../database/work-session.repository';
import { WorkSessionEventOrmEntity } from '../database/work-session-event.orm-entity';
import { encodeSessionListCursor } from '../domain/session-list-cursor.policy';
import { mintSessionSlug } from '../domain/session-slug.policy';
import { FindSessionsQuery } from '../queries/find-sessions/find-sessions.query';
import { FindSessionsQueryHandler } from '../queries/find-sessions/find-sessions.query-handler';
import { WorkSessionMapper } from '../work-session.mapper';
import { workSessionRepositoryFake } from './session-repository.spec-support';

/**
 * The session list's cursor from the text a client sends to Postgres's cast: in
 * the sorts by time a forged key is refused as a bad argument (a 400) and never
 * as a failed query (a 500); by name the same text is a key like any other; and
 * the keys Postgres prints still walk sessions a microsecond apart or tied on
 * one, each exactly once, newest first and oldest first.
 */
describe('sessions: the list cursor (integration)', () => {
  let dataSource: DataSource;
  let handler: FindSessionsQueryHandler;
  let organizationId: string;
  let projectId: string;
  let userId: string;
  let hostId: string;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        WorkSessionOrmEntity,
        SessionCheckoutOrmEntity,
        WorkSessionEventOrmEntity,
        SessionCloudRunOrmEntity,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    // No session here runs in a vendor's cloud: a sync would throw.
    const { unexpected } = fakeOf<CloudRunsPort>('CloudRunsPort');
    const runs: CloudRunsPort = {
      launch: unexpected('launch'),
      read: unexpected('read'),
      followUp: unexpected('followUp'),
    };
    handler = new FindSessionsQueryHandler(
      new WorkSessionRepository(
        dataSource.getRepository(WorkSessionOrmEntity),
        dataSource,
        new WorkSessionMapper(),
        outboxServiceFake({
          transaction: <T>(work: (manager: EntityManager) => Promise<T>) =>
            dataSource.transaction(work),
        }),
      ),
      new CloudSessionSyncResolver(runs, workSessionRepositoryFake()),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = randomUUID();
    projectId = randomUUID();
    userId = randomUUID();
    hostId = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName")
       VALUES ($1, $2, 'Ana', 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', 'web')`,
      [projectId, organizationId],
    );
  });

  const page = (sort: SessionSortDto | undefined, limit: number, cursor?: string) =>
    handler.execute(
      new FindSessionsQuery({
        scope: {
          userId,
          organizationId,
          teamIds: [],
          grants: new Map<string, Set<string>>(),
          bypass: false,
        },
        page: 1,
        limit,
        sort,
        cursor,
      }),
    );

  const FORGED = ['yesterday', '2026-02-31 10:00:00+00', '2026-11-01 25:00:00+00'];

  it.each(FORGED)(
    'refuses a cursor whose key is %j before Postgres casts it, in both sorts by time',
    async (key) => {
      for (const sort of ['recent', 'oldest'] as const) {
        const forged = encodeSessionListCursor({ sort, key, id: randomUUID() });
        await expect(page(sort, 2, forged)).rejects.toBeInstanceOf(ArgumentInvalidException);
      }
      // No `sort` is `recent`, and its cursor is checked the same.
      const forged = encodeSessionListCursor({ sort: 'recent', key, id: randomUUID() });
      await expect(page(undefined, 2, forged)).rejects.toBeInstanceOf(ArgumentInvalidException);
    },
  );

  it.each(FORGED)('compares the key %j as text in the sort by name', async (key) => {
    const cursor = encodeSessionListCursor({ sort: 'name', key, id: randomUUID() });
    expect((await page('name', 2, cursor)).data).toEqual([]);
  });

  it('walks sessions that share a microsecond or differ by one, each once, forward and in reverse', async () => {
    // Two ties and their neighbours, all inside one millisecond; pages of two
    // and an odd group put page boundaries inside the ties.
    const instants = ['.123455', '.123456', '.123456', '.123456', '.123457', '.123457', '.123457'];
    const made: { id: string; instant: string }[] = [];
    for (const [index, instant] of instants.entries()) {
      const id = randomUUID();
      const at = `2026-11-01 10:00:00${instant}+00`;
      // Every other session has had no activity, so `recent` keys it by its creation.
      await dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "slug", "name", "agent",
            "createdAt", "lastEventAt")
         VALUES ($1, $2, $3, $4, $5, $6, 'tied', 'claude-code', $7, $8)`,
        [
          id,
          organizationId,
          projectId,
          userId,
          hostId,
          mintSessionSlug(),
          at,
          index % 2 ? at : null,
        ],
      );
      made.push({ id, instant });
    }
    const oldestFirst = [...made]
      .sort((a, b) => (a.instant + a.id < b.instant + b.id ? -1 : 1))
      .map((session) => session.id);

    const walk = async (sort: SessionSortDto) => {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const { data, nextCursor } = await page(sort, 2, cursor);
        expect(data.length).toBeGreaterThan(0);
        seen.push(...data.map((session) => session.id));
        cursor = nextCursor ? encodeSessionListCursor(nextCursor) : undefined;
      } while (cursor && seen.length <= made.length);
      return seen;
    };

    expect(await walk('oldest')).toEqual(oldestFirst);
    expect(await walk('recent')).toEqual([...oldestFirst].reverse());
    // Every name is the same, so the id alone orders the walk.
    expect(await walk('name')).toEqual(made.map((session) => session.id).sort());
  });
});
