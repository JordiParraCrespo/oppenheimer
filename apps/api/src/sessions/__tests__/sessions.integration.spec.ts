import { randomUUID } from 'node:crypto';
import { systemClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import {
  type BotId,
  type HostId,
  type OrganizationId,
  type ProjectId,
  SESSION_CHILD_MAX_RUNNING,
  type SessionId,
  SYSTEM_ROLE_PERMISSIONS,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { sentStatements } from '../../__tests__/sent-statements.spec-support';
import { ProjectMapper } from '../../projects/database/project.mapper';
import { ProjectOrmEntity } from '../../projects/database/project.orm-entity';
import { ProjectRepository } from '../../projects/database/project.repository';
import { ProjectRepositoryOrmEntity } from '../../projects/database/project-repository.orm-entity';
import { SessionLookupResolver } from '../application/session-lookup.resolver';
import { SessionCheckoutOrmEntity } from '../database/session-checkout.orm-entity';
import { SessionCloudRunOrmEntity } from '../database/session-cloud-run.orm-entity';
import { WorkSessionMapper } from '../database/work-session.mapper';
import { WorkSessionOrmEntity } from '../database/work-session.orm-entity';
import { WorkSessionRepository } from '../database/work-session.repository';
import { WorkSessionEventOrmEntity } from '../database/work-session-event.orm-entity';
import { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import { cloudRunLogEntries } from '../domain/cloud/cloud-session-sync.policy';
import {
  type CloudRunReport,
  SessionCloudRunEntity,
} from '../domain/cloud/session-cloud-run.entity';
import { mintSessionSlug } from '../domain/naming/session-slug.policy';
import {
  decodeSessionListCursor,
  encodeSessionListCursor,
} from '../domain/session-list-cursor.policy';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { TURN_EVENT_KINDS } from '../domain/transcript/session-turn.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';

/**
 * The log, the fold and the composite keys, against a real Postgres: what the
 * **database** enforces. A foreign project is rejected by a constraint, not a check
 * somebody remembered; `seq` stays dense under concurrent appends; closing a session
 * leaves the row where it was. Each failure would mean a second directory, a second
 * branch or a stranger's conversation state.
 *
 * The schema is built by the migrations, not `synchronize`, so a bad migration fails
 * here rather than in production.
 */
describe('sessions: the log, the fold and the keys (integration)', () => {
  let dataSource: DataSource;
  let repository: WorkSessionRepository;
  let organizationId: OrganizationId;
  let otherOrganizationId: OrganizationId;
  let projectId: ProjectId;
  let foreignProjectId: ProjectId;
  let installationId: string;
  let foreignInstallationId: string;
  let hostId: HostId;
  let userId: UserId;

  const scope = () => ({
    userId,
    organizationId,
    teamIds: [] as string[],
    grants: new Map<string, Set<string>>(),
    bypass: false,
  });

  /**
   * Nothing here asserts on the outbox: its transaction is the data source's
   * own, staging writes nothing, and there is no relay to wake.
   */
  const outbox = () =>
    outboxServiceFake({
      transaction: <T>(work: (manager: EntityManager) => Promise<T>) =>
        dataSource.transaction(work),
      stageEvents: async () => undefined,
    });

  function session(
    overrides: Partial<{ idempotencyKey: string | null; slug: string; folder: string }> = {},
  ) {
    return WorkSessionEntity.request({
      organizationId,
      projectId,
      createdByUserId: userId,
      hostId,
      // Minted the way a real session's is: six hex digits of a UUID collide
      // inside the 250-session walk often enough to fail a run.
      slug: overrides.slug ?? mintSessionSlug(),
      agent: 'claude-code',
      idempotencyKey: overrides.idempotencyKey ?? null,
      ...(overrides.folder ? { place: 'folder' as const, folder: overrides.folder } : {}),
    });
  }

  function checkout(
    work: WorkSessionEntity,
    overrides: Partial<{
      installationId: string;
      githubRepoId: string;
      directoryName: string;
      startCommit: string;
    }> = {},
  ) {
    return SessionCheckoutEntity.createNew({
      organizationId: work.organizationId,
      sessionId: work.id,
      installationId: overrides.installationId ?? installationId,
      githubRepoId: overrides.githubRepoId ?? '4242',
      repositoryFullName: 'acme/xrp-mobile',
      directoryName: overrides.directoryName ?? 'xrp-mobile',
      baseBranch: 'main',
      startCommit: overrides.startCommit,
      branch: `oppenheimer/xrp-mobile/${work.slug}`,
    });
  }

  const requested = (key = randomUUID()) => [
    {
      idempotencyKey: `session.requested:${key}`,
      source: 'api' as const,
      kind: SESSION_EVENT_KINDS.REQUESTED,
      payload: { agent: 'claude-code' },
    },
  ];

  beforeAll(async () => {
    // The migrated schema, not `synchronize`: a session's composite keys reference
    // the project, checkout and installation tables, and only the SQL has them.
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        WorkSessionOrmEntity,
        SessionCheckoutOrmEntity,
        WorkSessionEventOrmEntity,
        SessionCloudRunOrmEntity,
        ProjectOrmEntity,
        ProjectRepositoryOrmEntity,
      ],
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
    otherOrganizationId = newId();
    userId = newId();
    hostId = newId();

    for (const [id, name] of [
      [organizationId, 'Acme'],
      [otherOrganizationId, 'Other'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, $2, $3)`,
        [id, name, `${name.toLowerCase()}-${id.slice(0, 8)}`],
      );
    }

    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, $3, $4, $5, false)`,
      [userId, `${userId}@example.com`, 'Jordi', 'Jordi', 'Parra'],
    );
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, $3, $4, $5)`,
      [hostId, userId, 'devbox', 'key', randomUUID()],
    );

    projectId = await insertProject(organizationId, 'xrp-mobile');
    foreignProjectId = await insertProject(otherOrganizationId, 'xrp-mobile');
    installationId = await insertInstallation(organizationId);
    foreignInstallationId = await insertInstallation(otherOrganizationId);
  });

  async function insertProject(org: string, slug: string): Promise<ProjectId> {
    const id = newId<ProjectId>();
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug")
       VALUES ($1, $2, $3, $4)`,
      [id, org, slug, slug],
    );
    return id;
  }

  /**
   * GitHub's installation ids are unique among live rows, and every test
   * inserts two more into this file's database: counted, so no two can match,
   * as a random offset once did.
   */
  let lastGithubInstallationId = 0;

  async function insertInstallation(org: string): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "github_installation"
         ("id", "organizationId", "githubInstallationId", "accountLogin", "accountType",
          "repositorySelection", "installedByUserId")
       VALUES ($1, $2, $3, $4, 'Organization', 'all', $5)`,
      [id, org, ++lastGithubInstallationId, 'acme', userId],
    );
    return id;
  }

  const events = (sessionId: SessionId) =>
    dataSource.query(
      `SELECT "seq", "kind", "idempotencyKey", "source" FROM "work_session_event"
        WHERE "sessionId" = $1 ORDER BY "seq"`,
      [sessionId],
    ) as Promise<{ seq: number; kind: string; idempotencyKey: string; source: string }[]>;

  /** Every statement `run` sends to Postgres, in order. */
  const statementsOf = async (run: () => Promise<unknown>): Promise<string[]> =>
    (await sentStatements(run)).map((statement) => statement.sql);

  /** One entry of the runner's, as it reports a session's lifecycle. */
  const reported = (kind: string, payload: Record<string, unknown> = {}) => ({
    idempotencyKey: `${kind}:${randomUUID()}`,
    source: 'runner' as const,
    kind,
    payload,
  });

  const observed = (key: string) => ({
    idempotencyKey: key,
    source: 'runner' as const,
    kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
    payload: { state: 'working' },
  });

  describe('creating a session', () => {
    it('writes the row, its checkouts and the first entry of its log together', async () => {
      const work = session();
      const first = checkout(work);
      work.attachCheckout(first);

      const { created } = await repository.createIfUnclaimed(work, [
        ...requested(),
        {
          idempotencyKey: `cwd:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.CWD_SET,
          payload: { checkoutId: first.id },
        },
      ]);

      expect(created).toBe(true);
      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.state).toBe('starting');
      // The fold ran inside the same transaction as the insert, so the row is never
      // eventually-consistent with its own log.
      expect(row.lastEventAt).not.toBeNull();
      expect(row.cwdCheckoutId).toBe(first.id);
      expect((await events(work.id)).map((entry) => entry.kind)).toEqual([
        'session.requested',
        'session.cwd_set',
      ]);
    });

    it('holds a parent’s running-children cap when two children race for its last slot', async () => {
      const parent = session();
      await repository.createIfUnclaimed(parent, requested());
      const child = () =>
        WorkSessionEntity.request({
          organizationId,
          projectId,
          createdByUserId: userId,
          hostId,
          slug: mintSessionSlug(),
          agent: 'claude-code',
          idempotencyKey: `spawn:${randomUUID()}`,
          child: { parentSessionId: parent.id, outliveParent: false, quiet: false, keep: false },
        });
      for (let i = 0; i < SESSION_CHILD_MAX_RUNNING - 1; i += 1) {
        await repository.createIfUnclaimed(child(), requested());
      }

      // Two connections, as two API processes would have.
      const outcomes = await Promise.all([
        repository.createIfUnclaimed(child(), requested()),
        repository.createIfUnclaimed(child(), requested()),
      ]);

      expect(outcomes.map((o) => o.refused).sort()).toEqual([null, 'too-many-children']);
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int FROM "work_session" WHERE "parentSessionId" = $1`,
        [parent.id],
      );
      expect(count).toBe(SESSION_CHILD_MAX_RUNNING);
    });

    // What breaks this: a cap that counts only the children still starting, or one
    // that counts a child whose agent is gone, so a parent runs out of places for good.
    it('counts the open children under the cap, and not a failed, closed or stopped one', async () => {
      const parent = session();
      await repository.createIfUnclaimed(parent, requested());
      const spawn = async () => {
        const child = WorkSessionEntity.request({
          organizationId,
          projectId,
          createdByUserId: userId,
          hostId,
          slug: mintSessionSlug(),
          agent: 'claude-code',
          idempotencyKey: `spawn:${randomUUID()}`,
          child: { parentSessionId: parent.id, outliveParent: false, quiet: false, keep: false },
        });
        const { refused } = await repository.createIfUnclaimed(child, requested());
        if (!refused) await repository.appendEvents(child, [reported(SESSION_EVENT_KINDS.STARTED)]);
        return { child, refused };
      };
      const open: WorkSessionEntity[] = [];
      for (let i = 0; i < SESSION_CHILD_MAX_RUNNING; i += 1) open.push((await spawn()).child);
      expect((await spawn()).refused).toBe('too-many-children');

      for (const [index, kind] of [
        SESSION_EVENT_KINDS.FAILED,
        SESSION_EVENT_KINDS.CLOSED,
        SESSION_EVENT_KINDS.STOPPED,
      ].entries()) {
        await repository.appendEvents(open[index] as WorkSessionEntity, [reported(kind)]);
        expect([kind, (await spawn()).refused]).toEqual([kind, null]);
        expect((await spawn()).refused).toBe('too-many-children');
      }
    });

    it('keeps the commit a child’s checkout is cut from, and refuses one that is not a commit id', async () => {
      // A create sent again must cut from the same commit; the check keeps
      // anything but a full object id off the runner's git command line.
      const head = '0123456789abcdef0123456789abcdef01234567';
      const work = session();
      work.attachCheckout(checkout(work, { startCommit: head }));
      await repository.createIfUnclaimed(work, requested());

      const stored = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(stored.checkouts.map((c) => c.startCommit)).toEqual([head]);

      const bad = session();
      bad.attachCheckout(checkout(bad, { startCommit: '--orphan' }));
      await expect(repository.createIfUnclaimed(bad, requested())).rejects.toThrow(
        /CHK_session_checkout_start_commit/,
      );
    });

    it('returns the session a retry already created, and mints nothing new', async () => {
      const key = `idem-${randomUUID()}`;
      const first = session({ idempotencyKey: key });
      await repository.createIfUnclaimed(first, requested());

      // A different slug and a different id, with the same client key: the second
      // must not produce a second directory or a second branch.
      const second = session({ idempotencyKey: key });
      const outcome = await repository.createIfUnclaimed(second, requested());

      expect(outcome.created).toBe(false);
      expect(outcome.session.id).toBe(first.id);
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int FROM "work_session" WHERE "organizationId" = $1`,
        [organizationId],
      );
      expect(count).toBe(1);
    });

    /**
     * The fold's columns are the projection, so **every** one must be written where
     * the fold runs. Regression: the append's row update hand-listed its
     * columns, so the four observation columns (the sidebar debounce's inputs) and
     * the three launch options reached the aggregate but never the row, unnoticed
     * because every assertion read the aggregate. So this one reads the row.
     */
    it('persists every column the fold projects, not the ones somebody listed', async () => {
      const work = session();
      const first = checkout(work);
      work.attachCheckout(first);

      await repository.createIfUnclaimed(work, [
        {
          idempotencyKey: `session.requested:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.REQUESTED,
          payload: {
            agent: 'claude-code',
            launch: {
              model: 'claude-opus-5-5',
              permission: 'auto',
              effort: 'high',
              environment: 'e_6845a1b2c3d4',
              teleport: 'session_01KpKLr7hb6j4zoBFARRi2ZM',
              remoteProject: 'Payments',
            },
          },
        },
        {
          idempotencyKey: `cwd:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.CWD_SET,
          payload: { checkoutId: first.id },
        },
        {
          idempotencyKey: `obs:${randomUUID()}`,
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'blocked' },
        },
        {
          idempotencyKey: `rep:${randomUUID()}`,
          source: 'runner',
          kind: SESSION_EVENT_KINDS.REPORT_PUBLISHED,
          payload: { hash: 'abc123' },
        },
      ]);

      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);

      // The launch the request stated, which a restart and the engine button read.
      expect(row.launchModel).toBe('claude-opus-5-5');
      expect(row.launchPermission).toBe('auto');
      expect(row.launchEffort).toBe('high');
      // A Codex cloud session's picked environment, which a create sent again reads.
      expect(row.launchEnvironment).toBe('e_6845a1b2c3d4');
      // The cloud session a worktree session continues, which a create sent again reads.
      expect(row.launchTeleport).toBe('session_01KpKLr7hb6j4zoBFARRi2ZM');
      // The remote project an Antigravity Remote Agents session opens, which a restart reads.
      expect(row.launchRemoteProject).toBe('Payments');
      // The observation columns the derived group is computed from.
      expect(row.lastObservedState).toBe('blocked');
      expect(row.reportHash).toBe('abc123');
      expect(row.ackedReportHash).toBeNull();

      // And the row agrees with a replay of its own log, which is the property
      // all of this exists to keep.
      const replayed = await repository.findOneById(scope(), work.id);
      expect(replayed.isSome()).toBe(true);
      expect(replayed.unwrap().launch).toEqual({
        model: 'claude-opus-5-5',
        permission: 'auto',
        effort: 'high',
        environment: 'e_6845a1b2c3d4',
        teleport: 'session_01KpKLr7hb6j4zoBFARRi2ZM',
        remoteProject: 'Payments',
      });
    });

    /**
     * The close a session is owed is what the hello reconciliation reads to send it
     * again. Regression: it was never folded, so a close lost with the link was
     * never sent again and the deleted session sat stopped for good.
     */
    it('persists a close owed and the host’s refusal of it, and reads them back for the hello', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const ask = (acceptUnpushedWork: boolean) => ({
        idempotencyKey: `session.close_requested:${randomUUID()}`,
        source: 'api' as const,
        kind: SESSION_EVENT_KINDS.CLOSE_REQUESTED,
        payload: { acceptUnpushedWork },
      });

      await repository.appendEvents(work, [ask(true)]);
      const [owed] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(owed.closeRequestedAt).toBeInstanceOf(Date);
      expect(owed.closeAcceptsUnpushedWork).toBe(true);
      const [row] = await repository
        .findUnresolvedForHostForMachine(hostId)
        .then((rows) => rows.filter((candidate) => candidate.session.id === work.id));
      expect(row.session.closeRequest?.acceptUnpushedWork).toBe(true);

      await repository.appendEvents(work, [
        {
          idempotencyKey: `refused-${randomUUID()}:1`,
          source: 'runner',
          kind: SESSION_EVENT_KINDS.COMMAND_FAILED,
          payload: { command: 'session.close', code: 'GIT_003', detail: 'rejected' },
        },
      ]);
      const [refused] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(refused.closeRequestedAt).toBeNull();
      expect(refused.closeAcceptsUnpushedWork).toBe(false);
      expect(refused.closeRefusalCode).toBe('GIT_003');
      expect(refused.closeRefusalDetail).toBe('rejected');
    });

    /**
     * What a heartbeat reads to send a stop again. Regression: a stop that missed
     * its host was kept nowhere, and the agent worked on under "Stopped".
     */
    it('persists a stop owed to the host, and reads it back until it is confirmed', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const entry = (kind: string, payload = {}) => ({
        idempotencyKey: `${kind}:${randomUUID()}`,
        source: 'api' as const,
        kind,
        payload,
      });
      const owedOnHost = async (held: SessionId[] = []) =>
        (await repository.findStoppedToSettleForMachine(hostId, held)).filter(
          (row) => row.id === work.id,
        );

      expect(await owedOnHost()).toEqual([]);
      await repository.appendEvents(work, [
        entry(SESSION_EVENT_KINDS.STARTED),
        entry(SESSION_EVENT_KINDS.STOPPED, { owed: true }),
      ]);
      const [owed] = await owedOnHost();
      expect(owed?.stopOwedSince).toBeInstanceOf(Date);
      expect(owed?.stopOwedSince).toEqual(owed?.stoppedAt);

      // The time read back is the one the lock's read compares, to the millisecond.
      const since = owed?.stopOwedSince?.getTime();
      await repository.appendEventsIf(
        work,
        [entry(SESSION_EVENT_KINDS.STOP_CONFIRMED)],
        (fold) => fold.stopOwedSince?.getTime() === since,
      );
      expect(await owedOnHost()).toEqual([]);
      // Stopped with none owed, it is still read when its host says it runs it.
      expect(await owedOnHost([work.id])).toHaveLength(1);
    });

    it('sends an owed stop only until a restart takes its place, which waits for it', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const entry = (kind: string, payload = {}) => ({
        idempotencyKey: `${kind}:${randomUUID()}`,
        source: 'api' as const,
        kind,
        payload,
      });
      await repository.appendEvents(work, [
        entry(SESSION_EVENT_KINDS.STARTED),
        entry(SESSION_EVENT_KINDS.STOPPED, { owed: true }),
      ]);
      const since = work.stopOwedSince;
      if (!since) throw new Error('no stop is owed');

      const order: string[] = [];
      let restart: Promise<unknown> = Promise.resolve();
      await repository.whileStopOwed(work, since, async () => {
        restart = repository
          .appendEvents(work, [entry(SESSION_EVENT_KINDS.RESTART_REQUESTED)])
          .then(() => order.push('restart'));
        await new Promise((resolve) => setTimeout(resolve, 200));
        order.push('stop');
        return true;
      });
      await restart;
      expect(order).toEqual(['stop', 'restart']);

      const late = vi.fn(async () => true);
      expect(await repository.whileStopOwed(work, since, late)).toBe(false);
      expect(late).not.toHaveBeenCalled();
    });

    it('lets two sessions with no idempotency key both land', async () => {
      // The partial unique is `WHERE "idempotencyKey" IS NOT NULL`: absent header,
      // absent protection — not a constraint several nulls collide on.
      await repository.createIfUnclaimed(session(), requested());
      await repository.createIfUnclaimed(session(), requested());

      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int FROM "work_session" WHERE "organizationId" = $1`,
        [organizationId],
      );
      expect(count).toBe(2);
    });
  });

  describe('points in time (#61)', () => {
    it('reads a session touched now as now, whatever zone the writer was in', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      // UTC+14: a zoneless column keeps the wall clock and loses the offset, so
      // it would come back fourteen hours in the future.
      const [[updated]]: [{ updatedAt: Date }[], number] = await dataSource.transaction(
        async (manager) => {
          await manager.query(`SET LOCAL TIME ZONE 'Pacific/Kiritimati'`);
          return manager.query(
            `UPDATE "work_session" SET "updatedAt" = now() WHERE "id" = $1 RETURNING "updatedAt"`,
            [work.id],
          );
        },
      );
      const off = Time.fromDate(updated.updatedAt).since(Time.now());
      expect(Math.abs(off.toMinutes())).toBeLessThan(1);
    });
  });

  describe('the composite keys', () => {
    it('rejects a session in another workspace’s project', async () => {
      // Not a handler check: the constraint makes it unrepresentable.
      await expect(
        dataSource.query(
          `INSERT INTO "work_session"
             ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent")
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'claude-code')`,
          [
            randomUUID(),
            organizationId,
            foreignProjectId,
            userId,
            hostId,
            'x',
            'bold-otter-000001',
          ],
        ),
      ).rejects.toThrow(/FK_work_session_project|foreign key/i);
    });

    it('rejects a checkout through another workspace’s installation', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      await expect(
        repository.insertCheckout(
          work,
          checkout(work, { installationId: foreignInstallationId }),
          [],
        ),
      ).rejects.toThrow(/FK_session_checkout_installation|foreign key/i);
    });

    it('refuses to unpair a host that still has sessions on it', async () => {
      // `ON DELETE RESTRICT`, because a host is a person's and the work on it is the
      // workspace's: deleting one must not evaporate the other.
      await repository.createIfUnclaimed(session(), requested());
      await expect(
        dataSource.query(`DELETE FROM "host" WHERE "id" = $1`, [hostId]),
      ).rejects.toThrow(/foreign key|violates/i);
    });
  });

  describe('appending to the log', () => {
    it('keeps seq dense under concurrent batches', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      // Every appender takes the same row lock, so they serialise. Without it two
      // batches read the same maximum and the log develops a gap or a duplicate.
      await Promise.all(
        Array.from({ length: 6 }, (_, batch) =>
          repository.appendEvents(work, [
            {
              idempotencyKey: `run-a:${batch}`,
              source: 'runner',
              kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
              payload: { state: 'working' },
            },
            {
              idempotencyKey: `run-b:${batch}`,
              source: 'runner',
              kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
              payload: { state: 'working' },
            },
          ]),
        ),
      );

      const log = await events(work.id);
      expect(log).toHaveLength(13);
      expect(log.map((entry) => entry.seq)).toEqual(
        Array.from({ length: 13 }, (_, index) => index + 1),
      );
    });

    it('appends only what a replayed batch had not landed', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const batch = [
        {
          idempotencyKey: 'run-1:1',
          source: 'runner' as const,
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: {},
        },
      ];

      const first = await repository.appendEvents(work, batch);
      const replay = await repository.appendEvents(work, batch);

      // Both attempts accept the key: see `SessionAppendOutcome`.
      expect(first.accepted).toEqual(['run-1:1']);
      expect(replay.accepted).toEqual(['run-1:1']);
      expect(replay.appended).toHaveLength(0);
      expect(await events(work.id)).toHaveLength(2);
    });

    it('folds the log onto the row in the same transaction', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      await repository.appendEvents(work, [
        {
          idempotencyKey: 'run-1:1',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: { agentSessionId: 'agent-9' },
        },
      ]);

      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.state).toBe('open');
      expect(row.stateSeq).toBe(1);
      expect(row.agentSessionId).toBe('agent-9');
    });

    it('refuses one oversized payload without refusing the batch', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      const outcome = await repository.appendEvents(work, [
        {
          idempotencyKey: 'run-1:1',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { blob: 'x'.repeat(9_000) },
        },
        {
          idempotencyKey: 'run-1:2',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: {},
        },
      ]);

      expect(outcome.rejected.map((row) => row.idempotencyKey)).toEqual(['run-1:1']);
      expect(outcome.accepted).toEqual(['run-1:2']);
      expect((await events(work.id)).map((entry) => entry.seq)).toEqual([1, 2]);
    });

    it('appends a batch in one insert, and reads nothing outside the transaction', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const batch = Array.from({ length: 10 }, (_, n) => observed(`run-1:${n}`));

      const sql = await statementsOf(() => repository.appendEventsForHost(hostId, work.id, batch));

      expect(
        sql.filter((statement) => statement.includes('INSERT INTO "work_session_event"')),
      ).toHaveLength(1);
      // The transaction is the whole of it: lock, latest turn, the insert, the
      // row, then only the turns the fold moved — no read before it, and no
      // statement per event.
      expect(sql[0]).toMatch(/^START TRANSACTION/);
      expect(sql.at(-1)).toBe('COMMIT');
      const inside = sql.slice(1, -1);
      expect(inside[0]).toMatch(/^SELECT \* FROM "work_session" WHERE "id" = \$1 FOR UPDATE$/);
      expect(inside[1]).toMatch(/^SELECT \* FROM "session_turn"/);
      expect(inside[2]).toMatch(/INSERT INTO "work_session_event"/);
      expect(inside[3]).toMatch(/^UPDATE "work_session"/);
      expect(
        inside.slice(4).every((statement) => statement.startsWith('INSERT INTO "session_turn"')),
      ).toBe(true);
      expect(inside.length).toBeLessThanOrEqual(5);
      expect((await events(work.id)).map((entry) => entry.seq)).toEqual(
        Array.from({ length: 11 }, (_, index) => index + 1),
      );
    });

    it('lands an in-batch duplicate key once, with no gap', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      const outcome = await repository.appendEvents(work, [
        observed('run-1:1'),
        { ...observed('run-1:2'), payload: { state: 'idle' } },
        { ...observed('run-1:1'), payload: { state: 'second copy' } },
        observed('run-1:3'),
      ]);

      expect(outcome.accepted).toEqual(['run-1:1', 'run-1:2', 'run-1:1', 'run-1:3']);
      expect(outcome.appended.map((entry) => [entry.seq, entry.idempotencyKey])).toEqual([
        [2, 'run-1:1'],
        [3, 'run-1:2'],
        [4, 'run-1:3'],
      ]);
      const log = await events(work.id);
      expect(log.map((entry) => entry.seq)).toEqual([1, 2, 3, 4]);
      // The first occurrence is the one that landed.
      const [first] = await dataSource.query(
        `SELECT "payload" FROM "work_session_event" WHERE "sessionId" = $1 AND "idempotencyKey" = 'run-1:1'`,
        [work.id],
      );
      expect(first.payload).toEqual({ state: 'working' });
    });

    it('rejects every key for a session on another host, and for a missing one, alike', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      const elsewhere = await repository.appendEventsForHost(newId(), work.id, [
        observed('run-1:1'),
      ]);
      const missing = await repository.appendEventsForHost(hostId, newId(), [observed('run-1:1')]);

      expect(elsewhere.isNone()).toBe(true);
      expect(missing.isNone()).toBe(true);
      expect(await events(work.id)).toHaveLength(1);
    });

    it('folds a host append onto the locked row, and hands back the session it built', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      const appended = await repository.appendEventsForHost(hostId, work.id, [
        {
          idempotencyKey: 'run-1:1',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: { agentSessionId: 'agent-9' },
        },
      ]);

      const { session: folded, outcome } = appended.unwrap();
      expect(folded.id).toBe(work.id);
      expect(folded.state).toBe('open');
      expect(outcome.appended.map((entry) => entry.seq)).toEqual([2]);
      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.state).toBe('open');
      expect(row.agentSessionId).toBe('agent-9');
    });

    it('stores the decision a blocked agent waits on, reads it back, and clears it on an answer', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const decision = {
        kind: 'permission',
        id: 'perm-1',
        title: 'Do you want to proceed?',
        detail: 'pnpm test',
        options: [{ label: 'Yes' }, { label: 'No' }],
      };

      await repository.appendEventsForHost(hostId, work.id, [
        { idempotencyKey: 'run-1:1', source: 'runner', kind: SESSION_EVENT_KINDS.STARTED },
        {
          idempotencyKey: 'run-1:2',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'blocked' },
        },
        {
          idempotencyKey: 'run-1:3',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_DECISION,
          payload: { decision },
        },
      ]);
      const stored = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(stored.pendingDecision).toEqual(decision);

      await repository.appendEvents(stored, [
        {
          idempotencyKey: `api:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.DECISION_ANSWERED,
          payload: { id: 'perm-1' },
        },
      ]);
      const [row] = await dataSource.query(
        `SELECT "pendingDecision" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(row.pendingDecision).toBeNull();
    });

    it('stores what the agent said it is doing, reads it back, and drops it once the screen speaks', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      await repository.appendEventsForHost(hostId, work.id, [
        { idempotencyKey: 'run-2:1', source: 'runner', kind: SESSION_EVENT_KINDS.STARTED },
        {
          idempotencyKey: 'run-2:2',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: {
            state: 'blocked',
            program: { state: 'blocked', kind: 'permission', message: 'approve Bash: pnpm test' },
          },
        },
      ]);
      const stored = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(stored.agentReport).toEqual({
        state: 'blocked',
        kind: 'permission',
        progress: null,
        message: 'approve Bash: pnpm test',
        title: null,
      });

      await repository.appendEventsForHost(hostId, work.id, [
        {
          idempotencyKey: 'run-2:3',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'working' },
        },
      ]);
      const [row] = await dataSource.query(
        `SELECT "agentReport" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(row.agentReport).toBeNull();
    });

    it('lets one of two answers to the same decision append, never both', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const decision = {
        kind: 'permission',
        id: 'perm-race',
        title: 'Do you want to proceed?',
        detail: null,
        options: [{ label: 'Yes' }, { label: 'No' }],
      };
      await repository.appendEventsForHost(hostId, work.id, [
        { idempotencyKey: 'race-1:1', source: 'runner', kind: SESSION_EVENT_KINDS.STARTED },
        {
          idempotencyKey: 'race-1:2',
          source: 'runner',
          kind: SESSION_EVENT_KINDS.AGENT_DECISION,
          payload: { decision },
        },
      ]);
      // Two requests, each holding the row as it read it: both see the decision pending.
      const tabs = await Promise.all([
        repository.findOneById(scope(), work.id),
        repository.findOneById(scope(), work.id),
      ]);
      const outcomes = await Promise.all(
        tabs.map((tab) =>
          repository.appendEventsIf(
            tab.unwrap(),
            [
              {
                idempotencyKey: `api:${randomUUID()}`,
                source: 'api',
                kind: SESSION_EVENT_KINDS.DECISION_ANSWERED,
                payload: { id: 'perm-race' },
              },
            ],
            (fold) => fold.pendingDecision?.id === 'perm-race',
          ),
        ),
      );
      expect(outcomes.filter((outcome) => outcome !== null)).toHaveLength(1);
      const answered = await dataSource.query(
        `SELECT count(*)::int AS n FROM "work_session_event" WHERE "sessionId" = $1 AND "kind" = $2`,
        [work.id, SESSION_EVENT_KINDS.DECISION_ANSWERED],
      );
      expect(answered[0].n).toBe(1);
    });

    it('keeps seq dense when two coalesced appends race a third', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      // What the link sends when it coalesces: several batches' events in one
      // append, raced here against a lone batch and against a replay of the first.
      const coalesced = (run: string) =>
        [1, 2, 3].map((n) => observed(`${run}:${n}`)) as ReturnType<typeof observed>[];
      const outcomes = await Promise.all([
        repository.appendEventsForHost(hostId, work.id, coalesced('run-a')),
        repository.appendEventsForHost(hostId, work.id, coalesced('run-b')),
        repository.appendEventsForHost(hostId, work.id, [observed('run-c:1')]),
        repository.appendEventsForHost(hostId, work.id, coalesced('run-a')),
      ]);

      expect(outcomes.every((outcome) => outcome.isSome())).toBe(true);
      const log = await events(work.id);
      expect(log.map((entry) => entry.seq)).toEqual(
        Array.from({ length: 8 }, (_, index) => index + 1),
      );
      expect(new Set(log.map((entry) => entry.idempotencyKey)).size).toBe(8);
      // Each append's own events are consecutive: a batch is numbered as one.
      for (const run of ['run-a', 'run-b']) {
        const seqs = log.filter((entry) => entry.idempotencyKey.startsWith(run)).map((e) => e.seq);
        expect(seqs).toEqual([seqs[0], seqs[0] + 1, seqs[0] + 2]);
      }
    });
  });

  describe('nothing is ever hard-deleted', () => {
    it('keeps the row and its slug when the host reports a close', async () => {
      const work = session({ slug: 'bold-otter-abc123' });
      await repository.createIfUnclaimed(work, requested());

      await repository.appendEvents(work, [
        {
          idempotencyKey: 'close:1',
          source: 'api',
          kind: SESSION_EVENT_KINDS.CLOSED,
          payload: {},
        },
      ]);

      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.state).toBe('resolved');
      expect(row.stoppedAt).not.toBeNull();

      // The tombstone: the slug cannot be taken again in this workspace, which is
      // what stops a new session inheriting a retired agent's conversation state.
      await expect(
        dataSource.query(
          `INSERT INTO "work_session"
             ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent")
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'claude-code')`,
          [randomUUID(), organizationId, projectId, userId, hostId, 'x', 'bold-otter-abc123'],
        ),
      ).rejects.toThrow(/UQ_work_session_organization_slug|duplicate key/i);
    });

    it('nulls cwdCheckoutId when the checkout the agent was in is retired', async () => {
      const work = session();
      const first = checkout(work);
      work.attachCheckout(first);
      await repository.createIfUnclaimed(work, [
        ...requested(),
        {
          idempotencyKey: `cwd:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.CWD_SET,
          payload: { checkoutId: first.id },
        },
      ]);
      const [created] = await dataSource.query(
        `SELECT "cwdCheckoutId" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(created.cwdCheckoutId).toBe(first.id);

      await repository.retireCheckout(work, first, [
        {
          idempotencyKey: 'remove:1',
          source: 'api',
          kind: SESSION_EVENT_KINDS.CHECKOUT_REMOVED,
          payload: { checkoutId: first.id },
        },
      ]);

      const [row] = await dataSource.query(`SELECT * FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.cwdCheckoutId).toBeNull();
      // The checkout row itself stays, with its directory name out of circulation.
      const [kept] = await dataSource.query(`SELECT * FROM "session_checkout" WHERE "id" = $1`, [
        first.id,
      ]);
      expect(kept.removedAt).not.toBeNull();
    });

    it('lets a repository be re-added, on a directory name it has not used', async () => {
      const work = session();
      const first = checkout(work);
      work.attachCheckout(first);
      await repository.createIfUnclaimed(work, requested());

      await repository.retireCheckout(work, first, [
        {
          idempotencyKey: `remove:${randomUUID()}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.CHECKOUT_REMOVED,
          payload: { checkoutId: first.id },
        },
      ]);

      // The repository unique is partial on `removedAt IS NULL`, so the same
      // repository may come back — but the directory unique is not, so it comes back
      // under a different name.
      const again = checkout(work, { directoryName: 'acme--xrp-mobile' });
      work.attachCheckout(again);
      await expect(repository.insertCheckout(work, again, [])).resolves.toBeDefined();

      await expect(
        repository.insertCheckout(work, checkout(work, { githubRepoId: '77' }), []),
      ).rejects.toThrow(/UQ_session_checkout_session_directory|duplicate key/i);
    });
  });

  describe('reading', () => {
    it('names the bots whose sessions are on a repository branch, ended ones included, and only theirs', async () => {
      // Regression: a routine's own bot opened a pull request through a
      // session, and nothing could tell it was that bot's, so the routine woke
      // it to review its own work.
      const botId = newId<BotId>();
      const otherBotId = newId<BotId>();
      for (const id of [botId, otherBotId]) {
        await dataSource.query(
          `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
          [id, organizationId],
        );
      }
      const started = (bot: BotId | null) =>
        WorkSessionEntity.request({
          organizationId,
          projectId,
          createdByUserId: userId,
          hostId,
          slug: mintSessionSlug(),
          agent: 'claude-code',
          ...(bot ? { origin: 'bot' as const, botId: bot } : {}),
        });
      const mine = started(botId);
      const theirs = started(otherBotId);
      const persons = started(null);
      for (const work of [mine, theirs, persons]) {
        work.attachCheckout(checkout(work));
        await repository.createIfUnclaimed(work, requested());
      }
      const branchOf = (work: WorkSessionEntity) => `oppenheimer/xrp-mobile/${work.slug}`;

      expect(
        await repository.findBotsOnBranchForSystem(organizationId, {
          githubRepoId: '4242',
          repositoryFullName: 'acme/xrp-mobile',
          branch: branchOf(mine),
        }),
      ).toEqual([botId]);
      // A person's session, another repository, another workspace: no bot.
      expect(
        await repository.findBotsOnBranchForSystem(organizationId, {
          githubRepoId: '4242',
          repositoryFullName: 'acme/xrp-mobile',
          branch: branchOf(persons),
        }),
      ).toEqual([]);
      expect(
        await repository.findBotsOnBranchForSystem(organizationId, {
          githubRepoId: '9999',
          repositoryFullName: 'acme/xrp-mobile',
          branch: branchOf(mine),
        }),
      ).toEqual([]);
      expect(
        await repository.findBotsOnBranchForSystem(otherOrganizationId, {
          githubRepoId: '4242',
          repositoryFullName: 'acme/xrp-mobile',
          branch: branchOf(mine),
        }),
      ).toEqual([]);

      // The pull request outlives the session: a retired checkout still counts.
      await dataSource.query(
        `UPDATE session_checkout SET "removedAt" = now() WHERE "sessionId" = $1`,
        [mine.id],
      );
      expect(
        await repository.findBotsOnBranchForSystem(organizationId, {
          githubRepoId: '4242',
          repositoryFullName: 'acme/xrp-mobile',
          branch: branchOf(mine),
        }),
      ).toEqual([botId]);

      // Only a bot's session names a bot, and deleting the bot leaves the session.
      await expect(
        dataSource.query(`UPDATE work_session SET "botId" = $1 WHERE id = $2`, [botId, persons.id]),
      ).rejects.toThrow(/CHK_work_session_bot/);
      await dataSource.query(`DELETE FROM bot WHERE id = $1`, [botId]);
      const [row] = await dataSource.query(`SELECT "botId" FROM work_session WHERE id = $1`, [
        mine.id,
      ]);
      expect(row.botId).toBeNull();
    });

    it('does not show one workspace’s sessions to another', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      const mine = await repository.findOneById(scope(), work.id);
      expect(mine.isSome()).toBe(true);

      const theirs = await repository.findOneById(
        { ...scope(), organizationId: otherOrganizationId },
        work.id,
      );
      expect(theirs.isNone()).toBe(true);
    });

    // What breaks this: a read that leaves the latest turn out, so a bot's
    // wake finds "no task" and skips every end of the sessions it follows,
    // and its looks at a running task skip too.
    it('reads a session back with its latest turn, one by id and in the list', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, [
        ...requested(),
        {
          idempotencyKey: `prompt.first:${randomUUID()}`,
          source: 'api' as const,
          kind: SESSION_EVENT_KINDS.PROMPT_FIRST,
          payload: { text: 'Fix the login test' },
        },
      ]);
      await repository.appendEvents(work, [
        {
          idempotencyKey: `started:${randomUUID()}`,
          source: 'runner',
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: {},
        },
      ]);
      const [stored] = await dataSource.query(
        `SELECT "seq", "state" FROM "session_turn" WHERE "sessionId" = $1 ORDER BY "seq" DESC LIMIT 1`,
        [work.id],
      );
      expect(stored).toBeDefined();

      const read = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(read.latestTurn).toMatchObject({ seq: stored.seq, state: stored.state });
      const listed = (await repository.findAllPaginated(scope(), { page: 1, limit: 50 })).data.find(
        (each) => each.id === work.id,
      );
      expect(listed?.latestTurn).toMatchObject({ seq: stored.seq, state: stored.state });
    });

    // What breaks this: a column missing from the statement that writes the turns
    // together, or one turn's value landing on another.
    it('writes every turn one append moved, each with its own fields', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const from = (source: 'api' | 'runner', kind: string, payload: Record<string, unknown>) => ({
        idempotencyKey: `${kind}:${randomUUID()}`,
        source,
        kind,
        payload,
      });
      const sql = await statementsOf(() =>
        repository.appendEvents(work, [
          from('api', SESSION_EVENT_KINDS.PROMPT_SENT, { text: 'First 🚀 "quoted"' }),
          from('runner', TURN_EVENT_KINDS.ENDED, {
            exitCode: 0,
            costUsd: 0.25,
            result: 'Done',
            inputTokens: 1200,
          }),
          from('api', SESSION_EVENT_KINDS.PROMPT_SENT, { text: 'Second' }),
        ]),
      );
      expect(
        sql.filter((statement) => statement.includes('INSERT INTO "session_turn"')),
      ).toHaveLength(1);

      const stored = await dataSource.query(
        `SELECT "state", "prompt", "exitCode", "costUsd", "startedAt", "endedAt"
           FROM "session_turn" WHERE "sessionId" = $1 ORDER BY "seq"`,
        [work.id],
      );
      expect(stored).toHaveLength(2);
      expect(stored[0]).toMatchObject({
        state: 'completed',
        prompt: 'First 🚀 "quoted"',
        exitCode: 0,
        costUsd: '0.250000',
        endedAt: expect.any(Date),
      });
      expect(stored[1]).toMatchObject({
        prompt: 'Second',
        exitCode: null,
        costUsd: null,
        endedAt: null,
      });
      expect(stored[1].state).not.toBe('completed');
    });

    // What breaks this: a column left out of the statement that writes the turns, out
    // of its order, or out of the list a conflict updates.
    it.each([
      ['inserted', 'at once'],
      ['updated', 'one by one'],
    ])('keeps every column of a turn %s, when its events come %s', async (_how, when) => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 10, minute));
      const entry = (minute: number, kind: string, payload: Record<string, unknown>) => ({
        idempotencyKey: `${kind}:${randomUUID()}`,
        source: 'runner' as const,
        kind,
        payload,
        occurredAt: at(minute),
      });
      const entries = [
        entry(0, SESSION_EVENT_KINDS.PROMPT_SENT, { text: 'Fix the login test' }),
        entry(1, SESSION_EVENT_KINDS.AGENT_OBSERVED, { state: 'working' }),
        entry(2, SESSION_EVENT_KINDS.FAILED, { code: 'X', detail: 'The pane was lost' }),
        entry(3, TURN_EVENT_KINDS.ENDED, {
          exitCode: 7,
          agentSessionId: 'agent-1',
          result: 'Half done',
          costUsd: 0.25,
          permissionDenials: 2,
          outputRef: 'out/1',
          model: 'claude-opus-5-6',
          inputTokens: 11,
          outputTokens: 12,
          cacheReadTokens: 13,
          cacheWriteTokens: 14,
        }),
      ];
      const batches = when === 'at once' ? [entries] : entries.map((each) => [each]);
      for (const batch of batches) await repository.appendEvents(work, batch);

      const [{ id: _id, createdAt: _created, updatedAt: _updated, ...stored }, ...others] =
        await dataSource.query(`SELECT * FROM "session_turn" WHERE "sessionId" = $1`, [work.id]);
      expect(others).toEqual([]);
      expect(stored).toEqual({
        organizationId,
        sessionId: work.id,
        seq: 1,
        origin: 'follow_up',
        drive: 'headless',
        state: 'failed',
        prompt: 'Fix the login test',
        observedWorking: true,
        startedAt: at(1),
        endedAt: at(2),
        exitCode: 7,
        agentSessionId: 'agent-1',
        result: 'Half done',
        failureDetail: 'The pane was lost',
        costUsd: '0.250000',
        permissionDenials: 2,
        outputRef: 'out/1',
        model: 'claude-opus-5-6',
        inputTokens: '11',
        outputTokens: '12',
        cacheReadTokens: '13',
        cacheWriteTokens: '14',
      });
    });

    // What breaks this: a cost that overflows `numeric(12,6)` reaching the
    // insert, which rolls back the append and leaves the turn live for good.
    it('ends a turn whose reported cost its column cannot hold, keeping the largest it can', async () => {
      const storedAfter = async (costUsd: number) => {
        const work = session();
        await repository.createIfUnclaimed(work, [
          ...requested(),
          {
            idempotencyKey: `prompt.first:${randomUUID()}`,
            source: 'api' as const,
            kind: SESSION_EVENT_KINDS.PROMPT_FIRST,
            payload: { text: 'Fix the login test' },
          },
        ]);
        await repository.appendEvents(work, [
          {
            idempotencyKey: `ended:${randomUUID()}`,
            source: 'runner',
            kind: TURN_EVENT_KINDS.ENDED,
            payload: { exitCode: 0, costUsd },
          },
        ]);
        const [row] = await dataSource.query(
          `SELECT "state", "costUsd" FROM "session_turn" WHERE "sessionId" = $1`,
          [work.id],
        );
        return row;
      };
      expect(await storedAfter(999_999.9999994)).toEqual({
        state: 'completed',
        costUsd: '999999.999999',
      });
      for (const tooLarge of [999_999.9999995, 999_999.9999999, 1_000_000]) {
        expect(await storedAfter(tooLarge)).toEqual({ state: 'completed', costUsd: null });
      }
    });

    // What breaks this: a turn read off the wrong end of a session's turns, or
    // off another session of the same page.
    it('gives each session of a page its own latest turn, however many it had', async () => {
      const [many, one, none] = [session(), session(), session()];
      for (const work of [many, one, none]) await repository.createIfUnclaimed(work, requested());
      await dataSource.query(
        `INSERT INTO "session_turn" ("organizationId", "sessionId", "seq", "origin", "state")
         SELECT $1::uuid, $2::uuid, n, 'person', CASE n WHEN 12 THEN 'in_progress' ELSE 'completed' END
           FROM generate_series(1, 12) AS n
         UNION ALL SELECT $1::uuid, $3::uuid, 1, 'person', 'failed'`,
        [organizationId, many.id, one.id],
      );

      const { data } = await repository.findAllPaginated(scope(), { page: 1, limit: 50 });
      const turnOf = (id: string) => data.find((each) => each.id === id)?.latestTurn ?? null;
      expect(turnOf(many.id)).toMatchObject({ seq: 12, state: 'in_progress' });
      expect(turnOf(one.id)).toMatchObject({ seq: 1, state: 'failed' });
      expect(turnOf(none.id)).toBeNull();
    });

    // What breaks this: a session re-dispatched on a hello without its task, or
    // every open session's prompt and images read to be thrown away.
    it('reads for a hello the first task of the sessions still starting, and of no other', async () => {
      const withPrompt = async (text: string) => {
        const work = session();
        await repository.createIfUnclaimed(work, [
          ...requested(),
          {
            idempotencyKey: `prompt.first:${randomUUID()}`,
            source: 'api' as const,
            kind: SESSION_EVENT_KINDS.PROMPT_FIRST,
            payload: { text },
          },
        ]);
        return work;
      };
      const starting = await withPrompt('Start me');
      const open = await withPrompt('Already running');
      await repository.appendEvents(open, [
        {
          idempotencyKey: `started:${randomUUID()}`,
          source: 'runner',
          kind: SESSION_EVENT_KINDS.STARTED,
          payload: {},
        },
      ]);

      const rows = await repository.findUnresolvedForHostForMachine(hostId);
      const rowOf = (id: string) => rows.find((row) => row.session.id === id);
      expect(rowOf(starting.id)?.prompt).toBe('Start me');
      expect(rowOf(open.id)).toBeDefined();
      expect(rowOf(open.id)?.prompt).toBeUndefined();
    });

    // What breaks this: a read of the running states alone. The host still holds a
    // failed session's worktrees, and one stopped after it failed is still owed its stop.
    it('gives a host its failed sessions with the rest it holds, and not the closed ones', async () => {
      const failed = session();
      const closed = session();
      for (const work of [failed, closed]) await repository.createIfUnclaimed(work, requested());
      await repository.appendEvents(failed, [
        reported(SESSION_EVENT_KINDS.FAILED),
        reported(SESSION_EVENT_KINDS.STOPPED, { owed: true }),
      ]);
      await repository.appendEvents(closed, [reported(SESSION_EVENT_KINDS.CLOSED)]);

      const held = await repository.findUnresolvedForHostForMachine(hostId);
      expect(held.map((row) => row.session.id)).toEqual([failed.id]);
      const owed = await repository.findStoppedToSettleForMachine(hostId, [closed.id]);
      expect(owed.map((work) => work.id)).toEqual([failed.id]);
    });

    // What breaks this: a walk that pages by offset, or by a time several sessions
    // share, while the sessions it already handed out leave the result.
    it('hands the system every session once, oldest first, while each batch is stopped', async () => {
      const first = session();
      await repository.createIfUnclaimed(first, requested());
      // 1,100 copies in ten instants: three batches, each boundary inside a tie.
      await dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug",
            "agent", "state", "watchedPulls", "createdAt")
         SELECT gen_random_uuid(), "organizationId", "projectId", "createdByUserId", "hostId",
                "name", 'bold-otter-' || lpad(g::text, 6, '0'), "agent", 'open',
                '[{"githubRepoId": "4242", "number": 7}]'::jsonb,
                "createdAt" + (g % 10) * interval '1 microsecond'
           FROM "work_session", generate_series(1, 1100) g WHERE "id" = $1`,
        [first.id],
      );
      const oldestFirst = async (where: string) =>
        (
          (await dataSource.query(
            `SELECT "id" FROM "work_session" WHERE "hostId" = $1 AND ${where}
              ORDER BY "createdAt", "id"`,
            [hostId],
          )) as { id: string }[]
        ).map(({ id }) => id);
      const everyone = await oldestFirst('true');
      const watching = await oldestFirst(`"state" = 'open'`);
      const walk = async (
        batches: AsyncIterable<WorkSessionEntity[]>,
        then: (ids: string[]) => Promise<unknown> = async () => undefined,
      ) => {
        const seen: string[][] = [];
        for await (const batch of batches) {
          seen.push(batch.map(({ id }) => id));
          await then(seen[seen.length - 1]);
        }
        return seen;
      };

      const woken = await walk(repository.findWatchingPullForSystem(organizationId, '4242', 7));
      expect(woken.flat()).toEqual(watching);
      expect(woken.length).toBeGreaterThan(1);

      const stopped = await walk(repository.findRunningOnHostForSystem(hostId), (ids) =>
        dataSource.query(`UPDATE "work_session" SET "stoppedAt" = now() WHERE "id" = ANY($1)`, [
          ids,
        ]),
      );
      expect(stopped.flat()).toEqual(everyone);
      expect(await walk(repository.findRunningOnHostForSystem(hostId))).toEqual([]);

      const closed = await walk(repository.findUnresolvedOnHostForSystem(hostId), (ids) =>
        dataSource.query(`UPDATE "work_session" SET "state" = 'resolved' WHERE "id" = ANY($1)`, [
          ids,
        ]),
      );
      expect(closed.flat()).toEqual(everyone);
    });

    // What breaks this: a terminal kept open on a session that was stopped or
    // closed, or its check loading the session's checkouts and turns each minute.
    it('answers where a session runs and whether it still does, off its one row', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const lookup = new SessionLookupResolver(repository);
      const attach = () => lookup.findAttachTarget(work.id);
      const target = { id: work.id, organizationId, hostId };

      const statements = await statementsOf(attach);
      expect(statements).toHaveLength(1);
      expect(await attach()).toEqual({ ...target, state: 'live' });
      await dataSource.query(`UPDATE "work_session" SET "stoppedAt" = now() WHERE "id" = $1`, [
        work.id,
      ]);
      expect(await attach()).toEqual({ ...target, state: 'stopped' });
      await dataSource.query(`UPDATE "work_session" SET "state" = 'resolved' WHERE "id" = $1`, [
        work.id,
      ]);
      expect(await attach()).toEqual({ ...target, state: 'resolved' });
      expect(await lookup.findAttachTarget(newId())).toBeNull();
    });

    it('reads a folder session back with its place and its path', async () => {
      const work = session({ folder: '/home/jordi/notes' });
      await repository.createIfUnclaimed(work, requested());

      const read = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(read.place).toBe('folder');
      expect(read.folderPath).toBe('/home/jordi/notes');
      const [row] = await dataSource.query(
        `SELECT "place", "folderPath" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(row).toEqual({ place: 'folder', folderPath: '/home/jordi/notes' });
    });

    it('refuses a row whose path does not match its place', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      await expect(
        dataSource.query(`UPDATE "work_session" SET "place" = 'folder' WHERE "id" = $1`, [work.id]),
      ).rejects.toThrow(/CHK_work_session_folder_path/);
      await expect(
        dataSource.query(`UPDATE "work_session" SET "folderPath" = '/srv' WHERE "id" = $1`, [
          work.id,
        ]),
      ).rejects.toThrow(/CHK_work_session_folder_path/);
      // Only a cloud session runs without a host: one that runs on a host keeps it.
      await expect(
        dataSource.query(`UPDATE "work_session" SET "hostId" = NULL WHERE "id" = $1`, [work.id]),
      ).rejects.toThrow(/CHK_work_session_cloud_host/);
      await expect(
        dataSource.query(`UPDATE "work_session" SET "place" = 'vm' WHERE "id" = $1`, [work.id]),
      ).rejects.toThrow(/CHK_work_session_place/);
      // A cloud session has no folder, as a worktree session has none.
      await expect(
        dataSource.query(`UPDATE "work_session" SET "place" = 'cloud' WHERE "id" = $1`, [work.id]),
      ).resolves.toBeDefined();
    });

    it('lists the caller’s recent folders on a host: distinct, newest first, bounded', async () => {
      const at = async (folder: string, minutesAgo: number) => {
        const work = session({ folder });
        await repository.createIfUnclaimed(work, requested());
        await dataSource.query(
          `UPDATE "work_session" SET "createdAt" = now() - make_interval(mins => $2) WHERE "id" = $1`,
          [work.id, minutesAgo],
        );
      };
      await at('/home/jordi/notes', 30);
      await at('/home/jordi/code', 20);
      await at('/home/jordi/notes', 10);
      await at('/srv/www', 40);
      // A worktree session is not a folder anybody picked.
      await repository.createIfUnclaimed(session(), requested());
      // Someone else's folder session on the same host is theirs.
      const other = newId<UserId>();
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Ana', 'Ana', 'B', false)`,
        [other, `${other}@example.com`],
      );
      await repository.createIfUnclaimed(
        WorkSessionEntity.request({
          organizationId,
          projectId,
          createdByUserId: other,
          hostId,
          slug: mintSessionSlug(),
          agent: 'shell',
          place: 'folder',
          folder: '/home/ana',
        }),
        requested(),
      );

      const recent = await repository.findRecentFolders(scope(), hostId, userId, 2);

      expect(recent.map((folder) => folder.path)).toEqual([
        '/home/jordi/notes',
        '/home/jordi/code',
      ]);
      expect(recent[0].lastUsedAt).toBeInstanceOf(Date);
      expect((await repository.findRecentFolders(scope(), hostId, userId, 8)).length).toBe(3);
    });

    it('counts what stops a project being archived', async () => {
      const open = session();
      await repository.createIfUnclaimed(open, requested());
      expect(await repository.countUnresolvedForProject(scope(), projectId)).toBe(1);

      await repository.appendEvents(open, [
        { idempotencyKey: 'close:1', source: 'api', kind: SESSION_EVENT_KINDS.CLOSED, payload: {} },
      ]);
      expect(await repository.countUnresolvedForProject(scope(), projectId)).toBe(0);
    });

    it('pages the log by seq', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      await repository.appendEvents(
        work,
        Array.from({ length: 4 }, (_, index) => ({
          idempotencyKey: `run-1:${index}`,
          source: 'runner' as const,
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'working' },
        })),
      );

      const first = await repository.findEvents(work, undefined, 2);
      expect(first.events.map((event) => event.seq)).toEqual([1, 2]);
      expect(first.nextSeq).toBe(2);

      const last = await repository.findEvents(work, 3, 10);
      expect(last.events.map((event) => event.seq)).toEqual([4, 5]);
      expect(last.nextSeq).toBeNull();
    });

    it('reads the last entries of the log, oldest first, and only this session’s', async () => {
      const work = session();
      const other = session();
      await repository.createIfUnclaimed(work, requested());
      await repository.createIfUnclaimed(other, requested());
      await repository.appendEvents(
        work,
        Array.from({ length: 4 }, (_, index) => ({
          idempotencyKey: `run-1:${index}`,
          source: 'runner' as const,
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'working' },
        })),
      );

      const latest = await repository.findLatestEvents(work, 3);
      expect(latest.map((event) => event.seq)).toEqual([3, 4, 5]);
      expect((await repository.findLatestEvents(other, 10)).map((event) => event.seq)).toEqual([1]);
    });

    describe('the session list', () => {
      async function sessions(count: number): Promise<WorkSessionEntity[]> {
        const made: WorkSessionEntity[] = [];
        for (let n = 0; n < count; n += 1) {
          const work = session();
          await repository.createIfUnclaimed(work, requested());
          made.push(work);
        }
        return made;
      }

      /** Every page by cursor, the way the console walks it, calling `between` after each. */
      async function walk(
        sort: 'recent' | 'oldest' | 'name',
        between: (page: number) => Promise<void> = async () => undefined,
      ): Promise<string[]> {
        const seen: string[] = [];
        let cursor: string | undefined;
        for (let page = 1; page < 50; page += 1) {
          const result = await repository.findAllPaginated(scope(), {
            page: 1,
            limit: 100,
            sort,
            cursor: cursor ? decodeSessionListCursor(cursor, sort) : undefined,
          });
          // The first page is a page; every one after it is a cursor's, uncounted.
          if (cursor) expect(result.total).toBeUndefined();
          seen.push(...result.data.map((work) => work.id));
          if (!result.nextCursor) return seen;
          // Through the wire format, so the encoding round-trips too.
          cursor = encodeSessionListCursor(result.nextCursor);
          await between(page);
        }
        throw new Error('the walk did not end');
      }

      it('walks 250 sessions by cursor, each exactly once, in every order', async () => {
        const made = await sessions(250);
        const ids = made.map((work) => work.id).sort();
        for (const sort of ['recent', 'oldest', 'name'] as const) {
          const seen = await walk(sort);
          expect(seen).toHaveLength(250);
          expect([...seen].sort()).toEqual(ids);
        }
      }, 120_000);

      it('never returns a session twice while sessions move to the top between pages', async () => {
        const made = await sessions(250);
        const seen = await walk('recent', async (page) => {
          // Activity on sessions already returned — and on some not yet — moves
          // them above the cursor while the walk is under way.
          await Promise.all(
            made
              .filter((_, index) => index % 10 === page)
              .map((work, index) =>
                repository.appendEvents(work, [observed(`move-${page}-${index}`)]),
              ),
          );
        });
        expect(new Set(seen).size).toBe(seen.length);
      }, 120_000);

      it('still pages by number, with the count', async () => {
        await sessions(5);
        const first = await repository.findAllPaginated(scope(), { page: 1, limit: 2 });
        expect(first).toMatchObject({ total: 5, page: 1, limit: 2 });
        expect(first.data).toHaveLength(2);
        expect(first.nextCursor).not.toBeNull();
        const last = await repository.findAllPaginated(scope(), { page: 3, limit: 2 });
        expect(last.data).toHaveLength(1);
        expect(last.nextCursor).toBeNull();

        // A page's cursor carries on from where the page ended.
        const next = await repository.findAllPaginated(scope(), {
          page: 1,
          limit: 2,
          cursor: first.nextCursor ?? undefined,
        });
        const second = await repository.findAllPaginated(scope(), { page: 2, limit: 2 });
        expect(next.data.map((work) => work.id)).toEqual(second.data.map((work) => work.id));
      });

      /**
       * The console asks for `resolved=false` because resolved tombstones pile
       * up with every session closed: at 499 sessions with 20 open, walking
       * them made each list read five requests and tripped the rate limit.
       */
      it('leaves resolved sessions out, or keeps only them, as `resolved` says', async () => {
        const [open, closed] = await sessions(2);
        await repository.appendEvents(closed, [
          {
            idempotencyKey: 'close:1',
            source: 'api',
            kind: SESSION_EVENT_KINDS.CLOSED,
            payload: {},
          },
        ]);
        const ids = async (resolved?: boolean) =>
          (await repository.findAllPaginated(scope(), { page: 1, limit: 10, resolved })).data
            .map((work) => work.id)
            .sort();
        expect(await ids(false)).toEqual([open.id]);
        expect(await ids(true)).toEqual([closed.id]);
        expect(await ids()).toEqual([open.id, closed.id].sort());
      });

      /**
       * The sidebar reads the closed sessions a page at a time by cursor: a
       * walk that skipped one, repeated one or let a live one in would draw a
       * closed list that lies about what was closed.
       */
      it('walks the closed sessions by cursor, each once, and none of the live ones', async () => {
        const made = await sessions(9);
        const closed = made.slice(0, 7);
        for (const work of closed) {
          await repository.appendEvents(work, [
            {
              idempotencyKey: `close:${work.id}`,
              source: 'api',
              kind: SESSION_EVENT_KINDS.CLOSED,
              payload: {},
            },
          ]);
        }
        const seen: string[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < 10; page += 1) {
          const result = await repository.findAllPaginated(scope(), {
            page: 1,
            limit: 3,
            resolved: true,
            cursor: cursor ? decodeSessionListCursor(cursor, 'recent') : undefined,
          });
          // The first page counts, so the sidebar can say how many were closed.
          if (!cursor) expect(result.total).toBe(7);
          seen.push(...result.data.map((work) => work.id));
          if (!result.nextCursor) break;
          cursor = encodeSessionListCursor(result.nextCursor);
        }
        expect(seen).toHaveLength(7);
        expect([...seen].sort()).toEqual(closed.map((work) => work.id).sort());
      });

      /**
       * `q` is the sidebar's search, asked of the API: a `%` or `_` read as a
       * wildcard matched sessions the reader never typed, and a match that
       * cared about case missed the ones the browser's search finds.
       */
      it('searches names, the project’s name and repositories, case-insensitive and literally', async () => {
        const [percent, hundred, snake, camel] = await sessions(4);
        const name = (work: WorkSessionEntity, text: string) =>
          dataSource.query(`UPDATE "work_session" SET "name" = $1 WHERE "id" = $2`, [
            text,
            work.id,
          ]);
        await name(percent, 'Fix 100% CPU');
        await name(hundred, 'Fix 1000 CPU');
        await name(snake, 'snake_case keys');
        await name(camel, 'snakeXcase keys');
        const repo = session();
        repo.attachCheckout(checkout(repo));
        await repository.createIfUnclaimed(repo, requested());
        await dataSource.query(
          `UPDATE "session_checkout" SET "repositoryFullName" = 'acme/Billing-API' WHERE "sessionId" = $1`,
          [repo.id],
        );
        await dataSource.query(`UPDATE "project" SET "name" = 'Mobile app' WHERE "id" = $1`, [
          projectId,
        ]);

        const ids = async (q: string) =>
          (await repository.findAllPaginated(scope(), { page: 1, limit: 10, q })).data
            .map((work) => work.id)
            .sort();
        expect(await ids('100%')).toEqual([percent.id]);
        expect(await ids('E_C')).toEqual([snake.id]);
        expect(await ids('billing-api')).toEqual([repo.id]);
        expect(await ids('MOBILE')).toHaveLength(5);
        expect(await ids('\\')).toEqual([]);
      });

      /**
       * The Unassigned project is drawn in the reader's language, which the
       * stored name is not: the console says when the term matched its label,
       * and only that project's sessions match for it.
       */
      it('matches the Unassigned project when the console says the term matched its label', async () => {
        await sessions(2);
        await dataSource.query(`UPDATE "project" SET "isUnassigned" = true WHERE "id" = $1`, [
          projectId,
        ]);
        const count = async (unassigned: boolean) =>
          (
            await repository.findAllPaginated(scope(), {
              page: 1,
              limit: 10,
              q: 'sin asignar',
              unassigned,
            })
          ).data.length;
        expect(await count(false)).toBe(0);
        expect(await count(true)).toBe(2);
        await dataSource.query(`UPDATE "project" SET "isUnassigned" = false WHERE "id" = $1`, [
          projectId,
        ]);
        expect(await count(true)).toBe(0);
      });
    });
  });

  describe('concurrency the row lock decides', () => {
    it('keeps resolved when a stop lands on a stale instance', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());

      // Two requests, two aggregates, both loaded before either wrote. Without
      // re-seating the fold from the locked row, the stop would fold onto its own
      // `open` copy and write the projection back over a terminal log.
      const closing = (await repository.findOneById(scope(), work.id)).unwrap();
      const stopping = (await repository.findOneById(scope(), work.id)).unwrap();

      await repository.appendEvents(closing, [
        { idempotencyKey: 'close:1', source: 'api', kind: SESSION_EVENT_KINDS.CLOSED, payload: {} },
      ]);
      await repository.appendEvents(stopping, [
        { idempotencyKey: 'stop:1', source: 'api', kind: SESSION_EVENT_KINDS.STOPPED, payload: {} },
      ]);

      const [row] = await dataSource.query(`SELECT "state" FROM "work_session" WHERE "id" = $1`, [
        work.id,
      ]);
      expect(row.state).toBe('resolved');
      // And the aggregate the caller is holding agrees, because it was re-seated.
      expect(stopping.state).toBe('resolved');
    });

    it('lets an archive and a create race to one winner, never both', async () => {
      // The archive locks the project row, asks the question inside that lock and
      // writes `archivedAt` before releasing it; the create takes a share lock on
      // the same row inside its insert transaction. Whichever waits sees the other's
      // committed work.
      const projects = new ProjectRepository(
        dataSource.getRepository(ProjectOrmEntity),
        new ProjectMapper(),
        outbox(),
      );
      const work = session();

      const [archive, create] = await Promise.allSettled([
        projects.archiveIfUnused(scope(), projectId, new Date(), () =>
          repository.countUnresolvedForProject(scope(), projectId).then((open) => open > 0),
        ),
        repository.createIfUnclaimed(work, requested()),
      ]);

      expect(archive.status).toBe('fulfilled');
      expect(create.status).toBe('fulfilled');
      const archived = archive.status === 'fulfilled' && archive.value.result === 'archived';
      const inserted = create.status === 'fulfilled' && create.value.created;

      expect(archived).not.toBe(inserted);
      const [{ count }] = await dataSource.query(
        `SELECT count(*)::int FROM "work_session" WHERE "projectId" = $1 AND "state" <> 'resolved'`,
        [projectId],
      );
      const [row] = await dataSource.query(`SELECT "archivedAt" FROM "project" WHERE "id" = $1`, [
        projectId,
      ]);
      // The invariant the pair exists to hold: never an archived project with
      // unresolved work in it.
      expect(row.archivedAt === null || count === 0).toBe(true);
    });

    it('moves a session’s listing, folded from the log, and nothing else', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const target = await insertProject(organizationId, 'client-sites');

      const outcome = await repository.appendMove(work, target, [
        {
          idempotencyKey: `api:${randomUUID()}:${SESSION_EVENT_KINDS.MOVED}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.MOVED,
          payload: { from: projectId, to: target },
        },
      ]);

      expect(outcome).toBe('moved');
      const [row] = await dataSource.query(
        `SELECT "projectId", "slug" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(row).toEqual({ projectId: target, slug: work.slug });
      // Counted where it is listed: the old project no longer holds it for archiving.
      expect(await repository.countUnresolvedForProject(scope(), projectId)).toBe(0);
      expect(await repository.countUnresolvedForProject(scope(), target)).toBe(1);
    });

    it('refuses a move into a project an archive retired first, and writes nothing', async () => {
      const work = session();
      await repository.createIfUnclaimed(work, requested());
      const target = await insertProject(organizationId, 'retired');
      await dataSource.query(`UPDATE "project" SET "archivedAt" = now() WHERE "id" = $1`, [target]);

      const outcome = await repository.appendMove(work, target, [
        {
          idempotencyKey: `api:${randomUUID()}:${SESSION_EVENT_KINDS.MOVED}`,
          source: 'api',
          kind: SESSION_EVENT_KINDS.MOVED,
          payload: { from: projectId, to: target },
        },
      ]);

      expect(outcome).toBe('project-archived');
      const [row] = await dataSource.query(
        `SELECT "projectId" FROM "work_session" WHERE "id" = $1`,
        [work.id],
      );
      expect(row.projectId).toBe(projectId);
      expect((await events(work.id)).map((event) => event.kind)).not.toContain(
        SESSION_EVENT_KINDS.MOVED,
      );
    });
  });

  describe('a cloud session', () => {
    const run = (status: CloudRunReport['status'] = 'starting'): CloudRunReport => ({
      runId: 'run-1',
      status,
      branch: null,
      pullRequestUrl: null,
      summary: null,
    });

    function cloudSession(report = run(), id = newId<SessionId>(), idempotencyKey?: string) {
      return WorkSessionEntity.requestCloud({
        id,
        cloudRun: SessionCloudRunEntity.launched(
          {
            organizationId,
            sessionId: id,
            provider: 'cursor',
            externalId: `bc-${id}`,
            url: `https://cursor.com/agents?id=bc-${id}`,
            repositoryUrl: 'https://github.com/acme/api',
            run: report,
          },
          new Date(),
        ),
        organizationId,
        projectId,
        createdByUserId: userId,
        slug: mintSessionSlug(),
        agent: 'cursor',
        idempotencyKey,
      });
    }

    const reported = (report: CloudRunReport) =>
      cloudRunLogEntries(report.runId, report.status).map((entry) => ({
        ...entry,
        source: 'api' as const,
      }));

    it('answers one session to two requests under one key, which share the id it gives them', async () => {
      // The insert's conflict target is the key's index, so without the lock the
      // slower request can fail on the primary key instead of reading the first.
      for (let round = 0; round < 15; round += 1) {
        const id = newId<SessionId>();
        const key = `retry:${id}`;
        const outcomes = await Promise.all(
          Array.from({ length: 4 }, () =>
            repository.createIfUnclaimed(cloudSession(run(), id, key), requested()),
          ),
        );
        expect(outcomes.filter((outcome) => outcome.created)).toHaveLength(1);
        expect(new Set(outcomes.map((outcome) => outcome.session.id))).toEqual(new Set([id]));
      }
    });

    it('waits for the request creating under the same key', async () => {
      const id = newId<SessionId>();
      const key = `retry:${id}`;
      const first = dataSource.createQueryRunner();
      await first.connect();
      try {
        await first.startTransaction();
        await first.query(
          `SELECT pg_advisory_xact_lock(hashtext('work_session.create:' || $1 || ':' || $2))`,
          [organizationId, key],
        );
        let settled = false;
        const second = repository
          .createIfUnclaimed(cloudSession(run(), id, key), requested())
          .finally(() => {
            settled = true;
          });
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(settled).toBe(false);
        await first.commitTransaction();
        await expect(second).resolves.toMatchObject({ created: true });
      } finally {
        if (first.isTransactionActive) await first.rollbackTransaction();
        await first.release();
      }
    });

    it("names the bot whose cloud session pushed a branch, by the run's repository", async () => {
      const botId = newId<BotId>();
      await dataSource.query(
        `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Juno')`,
        [botId, organizationId],
      );
      const id = newId<SessionId>();
      const work = WorkSessionEntity.requestCloud({
        id,
        cloudRun: SessionCloudRunEntity.launched(
          {
            organizationId,
            sessionId: id,
            provider: 'cursor',
            externalId: `bc-${id}`,
            url: null,
            repositoryUrl: 'https://github.com/acme/api',
            run: { ...run('running'), branch: 'cursor/fix-login' },
          },
          new Date(),
        ),
        organizationId,
        projectId,
        createdByUserId: userId,
        slug: mintSessionSlug(),
        agent: 'cursor',
        origin: 'bot',
        botId,
      });
      await repository.createIfUnclaimed(work, [...requested(), ...reported(run('running'))]);

      const lookup = (repositoryFullName: string, branch: string) =>
        repository.findBotsOnBranchForSystem(organizationId, {
          githubRepoId: '777',
          repositoryFullName,
          branch,
        });
      // GitHub reports the name in its own case; the run's URL is matched case-blind.
      expect(await lookup('Acme/API', 'cursor/fix-login')).toEqual([botId]);
      expect(await lookup('acme/api', 'cursor/other')).toEqual([]);
      expect(await lookup('acme/api-v2', 'cursor/fix-login')).toEqual([]);
    });

    it('is a session with no host, read back with its vendor half, in its project', async () => {
      const work = cloudSession(run('running'));
      const created = await repository.createIfUnclaimed(work, [
        ...requested(),
        ...reported(run('running')),
      ]);
      expect(created.created).toBe(true);

      const read = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(read).toMatchObject({ place: 'cloud', hostId: null, agent: 'cursor', projectId });
      expect(read.cloudRun).toMatchObject({
        provider: 'cursor',
        externalId: `bc-${work.id}`,
        latestRunId: 'run-1',
        status: 'running',
      });
      // The vendor's report folded like a runner's: open, and working.
      expect(read.state).toBe('open');
      expect(read.group(new Date())).toBe('working');

      const listed = await repository.findAllPaginated(scope(), { page: 1, limit: 20 });
      expect(listed.data.find((row) => row.id === work.id)?.cloudRun?.status).toBe('running');
    });

    it('lets only a cloud session go without a host', async () => {
      // A cloud session may also name one: Claude Code's is started by a host.
      const work = cloudSession();
      await repository.createIfUnclaimed(work, requested());
      await expect(
        dataSource.query(`UPDATE "work_session" SET "hostId" = $2 WHERE "id" = $1`, [
          work.id,
          hostId,
        ]),
      ).resolves.toBeDefined();
      const host = session();
      await repository.createIfUnclaimed(host, requested());
      await expect(
        dataSource.query(`UPDATE "work_session" SET "hostId" = NULL WHERE "id" = $1`, [host.id]),
      ).rejects.toThrow(/CHK_work_session_cloud_host/);
    });

    it('writes what the vendor said only while the run is the one it asked about', async () => {
      const work = cloudSession();
      await repository.createIfUnclaimed(work, requested());
      const first = (await repository.findOneById(scope(), work.id)).unwrap().cloudRun;
      const stale = (await repository.findOneById(scope(), work.id)).unwrap().cloudRun;
      if (!first || !stale) throw new Error('no cloud run read back');

      first.synced({ ...run('finished'), branch: 'cursor/fix-login' }, new Date());
      expect(await repository.saveCloudRunIf(first, 'run-1')).toBe(true);
      // A writer whose run is no longer the row's writes nothing.
      stale.synced(run('failed'), new Date());
      expect(await repository.saveCloudRunIf(stale, 'run-0')).toBe(false);

      const read = (await repository.findOneById(scope(), work.id)).unwrap().cloudRun;
      expect(read).toMatchObject({ status: 'finished', branch: 'cursor/fix-login' });
    });

    it('lands a report two reads made at once a single time', async () => {
      const work = cloudSession();
      await repository.createIfUnclaimed(work, requested());
      const a = (await repository.findOneById(scope(), work.id)).unwrap();
      const b = (await repository.findOneById(scope(), work.id)).unwrap();

      await Promise.all([
        repository.appendEvents(a, reported(run('finished'))),
        repository.appendEvents(b, reported(run('finished'))),
      ]);

      const kinds = (await events(work.id)).map((event) => event.kind);
      expect(kinds.filter((kind) => kind === SESSION_EVENT_KINDS.STARTED)).toHaveLength(1);
      expect(kinds.filter((kind) => kind === SESSION_EVENT_KINDS.AGENT_OBSERVED)).toHaveLength(1);
      const read = (await repository.findOneById(scope(), work.id)).unwrap();
      expect(read.group(new Date())).toBe('idle');
    });

    it('goes with its session’s workspace', async () => {
      const work = cloudSession();
      await repository.createIfUnclaimed(work, requested());
      await repository.eraseWorkspace(organizationId);
      const [{ count }] = await dataSource.query(
        `SELECT count(*) FROM session_cloud_run WHERE "sessionId" = $1`,
        [work.id],
      );
      expect(Number(count)).toBe(0);
    });
  });

  describe('the owner role', () => {
    it('manages the sessions of the active workspace', async () => {
      const rule = SYSTEM_ROLE_PERMISSIONS.owner.find(
        (candidate) => candidate.subject === 'Session',
      );
      expect(rule).toBeDefined();
      const ownerRules = async () => {
        const [role] = await dataSource.query(
          `SELECT "permissions" FROM "role" WHERE "name" = 'owner' AND "organizationId" IS NULL`,
        );
        return role.permissions as Record<string, unknown>[];
      };
      expect(await ownerRules()).toContainEqual(rule);
    });
  });
});
