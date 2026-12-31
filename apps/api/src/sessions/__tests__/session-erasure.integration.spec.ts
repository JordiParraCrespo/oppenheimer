import { randomUUID } from 'node:crypto';
import { systemClock } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId, ProjectId, SessionId, UserId } from '@oppenheimer/shared';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { SessionCheckoutOrmEntity } from '../database/session-checkout.orm-entity';
import { WorkSessionMapper } from '../database/work-session.mapper';
import { WorkSessionOrmEntity } from '../database/work-session.orm-entity';
import { WorkSessionRepository } from '../database/work-session.repository';
import { WorkSessionEventOrmEntity } from '../database/work-session-event.orm-entity';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';

/**
 * Erasing a workspace's sessions while a writer is mid-transaction. The erase
 * deletes the log before the sessions, and the log's key refuses a session that
 * still has events, so a writer that commits between the two deletes would make
 * deleting an account fail. Each case holds a writer's lock in a transaction of
 * its own, waits until Postgres reports the erase blocked behind it, and only
 * then writes and commits.
 */
describe('sessions: erasing a workspace (integration)', () => {
  let dataSource: DataSource;
  let repository: WorkSessionRepository;
  let organizationId: OrganizationId;
  let projectId: ProjectId;
  let hostId: HostId;
  let userId: UserId;

  const outbox = () =>
    outboxServiceFake({
      transaction: <T>(work: (manager: EntityManager) => Promise<T>) =>
        dataSource.transaction(work),
      stageEvents: async () => undefined,
    });

  const session = () =>
    WorkSessionEntity.request({
      organizationId,
      projectId,
      createdByUserId: userId,
      hostId,
      slug: `bold-otter-${randomUUID().slice(0, 6)}`,
      agent: 'claude-code',
      idempotencyKey: null,
    });

  const requested = () => [
    {
      idempotencyKey: `session.requested:${randomUUID()}`,
      source: 'api' as const,
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: { agent: 'claude-code' },
    },
  ];

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [WorkSessionOrmEntity, SessionCheckoutOrmEntity, WorkSessionEventOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();

    repository = new WorkSessionRepository(
      dataSource.getRepository(WorkSessionOrmEntity),
      dataSource,
      new WorkSessionMapper(),
      outbox(),
      systemClock,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    userId = newId();
    hostId = newId();
    projectId = newId();

    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, 'Jordi', 'Jordi', 'Parra', false)`,
      [userId, `${userId}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug")
       VALUES ($1, $2, 'xrp-mobile', 'xrp-mobile')`,
      [projectId, organizationId],
    );
  });

  /** A transaction on its own connection, and the backend pid Postgres gave it. */
  async function writer(): Promise<{ runner: QueryRunner; pid: number }> {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    const [{ pid }] = await runner.query(`SELECT pg_backend_pid() AS "pid"`);
    return { runner, pid };
  }

  /** Resolves once some other backend is waiting on a lock `pid` holds. */
  async function blockedBehind(pid: number): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const [{ waiting }] = await dataSource.query(
        `SELECT count(*)::int AS "waiting" FROM pg_stat_activity
          WHERE $1 = ANY (pg_blocking_pids("pid"))`,
        [pid],
      );
      if (waiting > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`nothing waited on backend ${pid}: the other side never took its lock`);
  }

  const insertEvent = (runner: QueryRunner, sessionId: SessionId) =>
    runner.query(
      `INSERT INTO "work_session_event"
         ("sessionId", "seq", "idempotencyKey", "source", "kind", "payload", "occurredAt")
       SELECT $1, COALESCE(max("seq"), 0) + 1, $2, 'runner', $3, '{}'::jsonb, now()
         FROM "work_session_event" WHERE "sessionId" = $1`,
      [sessionId, `late:${randomUUID()}`, SESSION_EVENT_KINDS.AGENT_OBSERVED],
    );

  async function nothingLeft(): Promise<void> {
    const [{ sessions }] = await dataSource.query(
      `SELECT count(*)::int AS "sessions" FROM "work_session" WHERE "organizationId" = $1`,
      [organizationId],
    );
    const [{ logged }] = await dataSource.query(
      `SELECT count(*)::int AS "logged" FROM "work_session_event" e
         JOIN "work_session" s ON s."id" = e."sessionId"
        WHERE s."organizationId" = $1`,
      [organizationId],
    );
    expect({ sessions, logged }).toEqual({ sessions: 0, logged: 0 });
  }

  it('waits for an append holding a session row, then erases what it wrote', async () => {
    const work = session();
    await repository.createIfUnclaimed(work, requested());

    // The append's own statements: the row lock, then the insert. The
    // repository runs them in one transaction with nothing to pause between.
    const { runner, pid } = await writer();
    try {
      await runner.query(`SELECT "id" FROM "work_session" WHERE "id" = $1 FOR UPDATE`, [work.id]);
      const erasing = repository.eraseWorkspace(organizationId);
      await blockedBehind(pid);
      await insertEvent(runner, work.id);
      await runner.commitTransaction();
      await expect(erasing).resolves.toBeUndefined();
    } finally {
      await runner.release();
    }

    await nothingLeft();
    const late = await repository.appendEventsForHost(hostId, work.id, [
      {
        idempotencyKey: `late:${randomUUID()}`,
        source: 'runner',
        kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
        payload: { state: 'working' },
      },
    ]);
    expect(late.isNone()).toBe(true);
  });

  // The regression: a plain error, so a prompt sent to a session whose workspace
  // was just erased read as a fault of the server.
  it('answers an append to an erased session as not found', async () => {
    const work = session();
    await repository.createIfUnclaimed(work, requested());
    await repository.eraseWorkspace(organizationId);

    await expect(
      repository.appendEvents(work, [
        {
          idempotencyKey: `late:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.INTERACTED,
          payload: { source: 'terminal' },
        },
      ]),
    ).rejects.toMatchObject({ code: 'SESSIONS_001' });
  });

  it('waits for a create holding its project, then erases the session it made', async () => {
    // A create's own statements: the project `FOR SHARE`, then the session and
    // its first entry.
    const { runner, pid } = await writer();
    const work = session();
    try {
      await runner.query(`SELECT "id" FROM "project" WHERE "id" = $1 FOR SHARE`, [projectId]);
      const erasing = repository.eraseWorkspace(organizationId);
      await blockedBehind(pid);
      await runner.manager.save(new WorkSessionMapper().toPersistence(work));
      await insertEvent(runner, work.id);
      await runner.commitTransaction();
      await expect(erasing).resolves.toBeUndefined();
    } finally {
      await runner.release();
    }

    await nothingLeft();
  });

  it('refuses a create that waited behind its host being unpaired', async () => {
    // Unpairing, the erasure's step before the sessions, is an update of the
    // host row. A create queued behind it must not land after the sessions go.
    const { runner, pid } = await writer();
    let creating: ReturnType<typeof repository.createIfUnclaimed> | undefined;
    try {
      await runner.query(`UPDATE "host" SET "unpairedAt" = now() WHERE "id" = $1`, [hostId]);
      creating = repository.createIfUnclaimed(session(), requested());
      await blockedBehind(pid);
      await runner.commitTransaction();
    } finally {
      await runner.release();
    }

    await expect(creating).resolves.toMatchObject({ created: false, refused: 'host-unpaired' });
    await nothingLeft();
  });
});
