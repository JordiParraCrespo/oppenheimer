import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionAnalyticsRepository } from '../database/session-analytics.repository';
import type { SessionAnalyticsRange } from '../database/session-analytics.repository.port';
import { SessionTokenUsageOrmEntity } from '../database/session-token-usage.orm-entity';
import { sessionActivityReport } from '../domain/activity/session-activity.policy';

/**
 * The Sessions tab's read of the logs against the schema the migrations
 * build: only the workspace's sessions (and one project's when asked), the
 * state an agent was in when the range began, a heartbeat dropped, a session
 * still working through a range it logged nothing in, and every session past
 * one batch of the read.
 * Regression: carrying only the last entry before the range handed a cloud
 * run cancelled before it the idle written after its stop, and not the stop,
 * so it counted as idle from the range's start to now. Carrying only the
 * last state and the last lifecycle entry dropped a retry made before the
 * range behind the start that followed it, so the retried attempt read as
 * one whose agent had run, and its failure as no failed start. Reading at
 * most 500 sessions left the rest out of the tab's totals and charts.
 */
describe('sessions: activity read (integration)', () => {
  let dataSource: DataSource;
  let reader: SessionAnalyticsRepository;

  const organizationId = newId<OrganizationId>();
  const otherOrganizationId = randomUUID();
  const projectId = randomUUID();
  const otherProjectId = newId<ProjectId>();
  const foreignProjectId = randomUUID();
  const userId = newId<UserId>();
  const hostId = randomUUID();
  const busy = randomUUID();
  const quiet = randomUUID();
  const seenAtRest = (['blocked', 'idle', 'done'] as const).map(
    (observed) => [randomUUID(), observed] as const,
  );
  const old = randomUUID();
  const elsewhere = randomUUID();
  const foreign = randomUUID();
  const cancelled = randomUUID();
  const retried = randomUUID();

  const range: SessionAnalyticsRange = {
    organizationId,
    userId,
    from: '2026-12-01',
    to: '2026-12-02',
    timeZone: 'UTC',
  };

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [SessionTokenUsageOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    reader = new SessionAnalyticsRepository(dataSource.getRepository(SessionTokenUsageOrmEntity));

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
    for (const [org, projects] of [
      [organizationId, [projectId, otherProjectId]],
      [otherOrganizationId, [foreignProjectId]],
    ] as const) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [org, `acme-${org.slice(0, 8)}`],
      );
      for (const project of projects) {
        await dataSource.query(
          `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', $3)`,
          [project, org, `web-${project.slice(0, 8)}`],
        );
      }
    }

    const session = (
      id: string,
      org: string,
      project: string,
      createdAt: string,
      lastEventAt: string,
      observed: string | null,
      state = 'open',
    ) =>
      dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug",
            "agent", "state", "createdAt", "lastEventAt", "lastObservedState", "origin")
         VALUES ($1, $2, $3, $4, $5, 'a session', $6, 'claude-code', $10, $7, $8, $9, 'automation')`,
        [
          id,
          org,
          project,
          userId,
          hostId,
          `s-${id.slice(0, 8)}`,
          createdAt,
          lastEventAt,
          observed,
          state,
        ],
      );
    await session(
      busy,
      organizationId,
      projectId,
      '2026-11-30T08:00:00Z',
      '2026-12-01T12:00:00Z',
      'working',
    );
    // Logged nothing in the range, but its agent was last seen working.
    await session(
      quiet,
      organizationId,
      projectId,
      '2026-11-20T08:00:00Z',
      '2026-11-20T09:00:00Z',
      'working',
    );
    // Nor did these, waiting on their person or at their prompt all along.
    for (const [id, observed] of seenAtRest) {
      await session(
        id,
        organizationId,
        projectId,
        '2026-11-20T08:00:00Z',
        '2026-11-20T09:00:00Z',
        observed,
      );
    }
    // These are not read: an ended session runs no agent, whatever was last seen of it,
    // and an agent the screen could not read was not seen at work.
    for (const [observed, state] of [
      ['working', 'failed'],
      ['working', 'resolved'],
      ['unknown', 'open'],
    ] as const) {
      await session(
        randomUUID(),
        organizationId,
        projectId,
        '2026-11-20T08:00:00Z',
        '2026-11-20T09:00:00Z',
        observed,
        state,
      );
    }
    // Last active long before the range, and at its prompt: it did not live in it.
    await session(
      old,
      organizationId,
      projectId,
      '2026-11-01T08:00:00Z',
      '2026-11-01T09:00:00Z',
      null,
    );
    await session(
      elsewhere,
      organizationId,
      otherProjectId,
      '2026-12-01T08:00:00Z',
      '2026-12-01T09:00:00Z',
      null,
    );
    await session(
      foreign,
      otherOrganizationId,
      foreignProjectId,
      '2026-12-01T08:00:00Z',
      '2026-12-01T09:00:00Z',
      null,
    );
    await session(
      cancelled,
      organizationId,
      otherProjectId,
      '2026-11-29T08:00:00Z',
      '2026-12-01T09:00:00Z',
      'idle',
    );
    await session(
      retried,
      organizationId,
      projectId,
      '2026-11-29T08:00:00Z',
      '2026-12-01T09:00:00Z',
      null,
    );

    let seq = 0;
    const log = (id: string, kind: string, at: string, payload: unknown = {}) => {
      seq += 1;
      return dataSource.query(
        `INSERT INTO "work_session_event"
           ("sessionId", "seq", "idempotencyKey", "source", "kind", "payload", "occurredAt")
         VALUES ($1, $2, $3, 'runner', $4, $5, $6)`,
        [id, seq, `k:${seq}`, kind, JSON.stringify(payload), at],
      );
    };
    await log(busy, 'session.requested', '2026-11-30T08:00:00Z');
    await log(busy, 'agent.observed', '2026-11-30T09:00:00Z', { state: 'idle' });
    await log(busy, 'agent.observed', '2026-11-30T20:00:00Z', { state: 'blocked' });
    await log(busy, 'pull.watched', '2026-11-30T21:00:00Z', {
      githubRepoId: 1,
      number: 7,
      watch: true,
    });
    await log(busy, 'agent.observed', '2026-12-01T10:00:00Z', { state: 'working' });
    await log(busy, 'agent.observed', '2026-12-01T10:05:00Z', { state: 'working' });
    await log(busy, 'pull.watched', '2026-12-01T11:00:00Z', {
      githubRepoId: 1,
      number: 8,
      watch: true,
    });
    await log(busy, 'pull.watched', '2026-12-01T11:30:00Z', {
      githubRepoId: 1,
      number: 9,
      watch: false,
    });
    await log(busy, 'session.stopped', '2026-12-01T12:00:00Z');
    await log(quiet, 'agent.observed', '2026-11-20T09:00:00Z', { state: 'working' });
    await log(cancelled, 'agent.observed', '2026-11-29T09:00:00Z', { state: 'working' });
    await log(cancelled, 'session.stopped', '2026-11-30T10:00:00Z');
    await log(cancelled, 'agent.observed', '2026-11-30T10:00:00Z', { state: 'idle' });
    await log(cancelled, 'pull.watched', '2026-12-01T09:00:00Z', {
      githubRepoId: 1,
      number: 10,
      watch: true,
    });
    await log(retried, 'session.requested', '2026-11-29T08:00:00Z');
    await log(retried, 'session.started', '2026-11-29T08:00:01Z');
    await log(retried, 'agent.observed', '2026-11-29T08:01:00Z', { state: 'working' });
    await log(retried, 'session.failed', '2026-11-29T09:00:00Z');
    await log(retried, 'session.retry_requested', '2026-11-30T10:00:00Z');
    await log(retried, 'session.started', '2026-11-30T10:00:01Z');
    await log(retried, 'session.failed', '2026-12-01T09:00:00Z');
    await log(foreign, 'agent.observed', '2026-12-01T09:00:00Z', { state: 'working' });
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('reads the workspace’s sessions that lived in the range, each from the state it began in', async () => {
    const sessions = await reader.activity(range, null);
    expect(sessions.map((s) => s.sessionId).sort()).toEqual(
      [busy, cancelled, elsewhere, quiet, retried, ...seenAtRest.map(([id]) => id)].sort(),
    );
    const read = sessions.find((s) => s.sessionId === busy);
    expect(read).toMatchObject({ origin: 'automation', place: 'worktree', hostId });
    expect(read?.events.map((e) => [e.kind, e.state ?? e.pull])).toEqual([
      ['session.requested', null],
      ['agent.observed', 'blocked'],
      ['agent.observed', 'working'],
      ['pull.watched', '1#8'],
      ['pull.watched', null],
      ['session.stopped', null],
    ]);
    expect(sessions.find((s) => s.sessionId === quiet)?.events).toEqual([
      {
        kind: 'agent.observed',
        at: Date.parse('2026-11-20T09:00:00Z'),
        state: 'working',
        pull: null,
      },
    ]);
  });

  it('carries a stop from before the range along with the state observed after it', async () => {
    const sessions = await reader.activity(range, null);
    const read = sessions.find((s) => s.sessionId === cancelled);
    expect(read?.events.map((e) => [e.kind, e.state ?? e.pull])).toEqual([
      ['session.stopped', null],
      ['agent.observed', 'idle'],
      ['pull.watched', '1#10'],
    ]);
  });

  it('carries a retry from before the range, so the attempt it began is judged on its own agent', async () => {
    const sessions = await reader.activity(range, null);
    const read = sessions.find((s) => s.sessionId === retried);
    expect(read?.events.map((e) => [e.kind, e.state])).toEqual([
      ['agent.observed', 'working'],
      ['session.retry_requested', null],
      ['session.started', null],
      ['session.failed', null],
    ]);
    const report = sessionActivityReport(read ? [read] : [], {
      days: ['2026-12-01', '2026-12-02'],
      timeZone: 'UTC',
      start: Date.parse('2026-12-01T00:00:00Z'),
      end: Date.parse('2026-12-03T00:00:00Z'),
      now: Date.parse('2026-12-05T00:00:00Z'),
    });
    expect(report.rows[0]?.failedStarts).toBe(1);
  });

  it('reads one project’s sessions when asked', async () => {
    const project = await reader.activity(range, otherProjectId);
    expect(project.map((s) => s.sessionId).sort()).toEqual([cancelled, elsewhere].sort());
  });

  it('reads every session past one batch, each with its own events', async () => {
    const crowded = newId<OrganizationId>();
    const crowdedProject = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Busy', $2)`,
      [crowded, `busy-${crowded.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', $3)`,
      [crowdedProject, crowded, `web-${crowdedProject.slice(0, 8)}`],
    );
    const ids: { id: string }[] = await dataSource.query(
      `INSERT INTO "work_session"
         ("organizationId", "projectId", "createdByUserId", "name", "slug", "agent", "place", "createdAt")
       SELECT $1, $2, $3, 'a session', 'crowd-' || n, 'claude-code', 'cloud', '2026-12-01T08:00:00Z'
         FROM generate_series(1, 501) AS n
       RETURNING "id"`,
      [crowded, crowdedProject, userId],
    );
    const lastById = ids
      .map((row) => row.id)
      .sort()
      .at(-1) as string;
    await dataSource.query(
      `INSERT INTO "work_session_event"
         ("sessionId", "seq", "idempotencyKey", "source", "kind", "payload", "occurredAt")
       VALUES ($1, 1, 'crowd', 'runner', 'agent.observed', '{"state":"working"}', '2026-12-01T09:00:00Z')`,
      [lastById],
    );

    const read = await reader.activity({ ...range, organizationId: crowded }, null);
    expect(new Set(read.map((s) => s.sessionId)).size).toBe(501);
    expect(read.find((s) => s.sessionId === lastById)?.events).toMatchObject([
      { kind: 'agent.observed', state: 'working' },
    ]);
  });
});
