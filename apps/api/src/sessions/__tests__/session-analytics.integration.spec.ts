import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionAnalyticsRepository } from '../database/session-analytics.repository';
import type { SessionAnalyticsRange } from '../database/session-analytics.repository.port';
import { SessionTokenUsageOrmEntity } from '../database/session-token-usage.orm-entity';

/**
 * `SessionAnalyticsReader` against the schema the migrations build: hours are
 * cut into the days of the caller's zone (Asia/Kolkata here, UTC+5:30, so an
 * hour on the UTC clock starts at half past in it), a person reads only their
 * own time, every transcript of a session sums into one row, and the plan's
 * readings come with the last one before the range, where its first rise
 * starts.
 */
describe('sessions: analytics reads (integration)', () => {
  const timeZone = 'Asia/Kolkata';
  let dataSource: DataSource;
  let reader: SessionAnalyticsRepository;

  const organizationId = newId<OrganizationId>();
  const otherOrganizationId = randomUUID();
  const projectId = randomUUID();
  const otherProjectId = randomUUID();
  const userId = newId<UserId>();
  const otherUserId = randomUUID();
  const hostId = randomUUID();
  const sessionId = newId<SessionId>();
  const otherSessionId = newId<SessionId>();

  // 2026-12-04 in Kolkata is 2026-12-03T18:30Z to 2026-12-04T18:30Z.
  const range: SessionAnalyticsRange = {
    organizationId,
    userId,
    from: '2026-12-04',
    to: '2026-12-04',
    timeZone,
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

    for (const id of [userId, otherUserId]) {
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Ana', 'Ana', 'Díaz', false)`,
        [id, `${id}@example.com`],
      );
    }
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    for (const [id, project, session] of [
      [organizationId, projectId, sessionId],
      [otherOrganizationId, otherProjectId, otherSessionId],
    ] as const) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [id, `acme-${id.slice(0, 8)}`],
      );
      await dataSource.query(
        `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', 'web')`,
        [project, id],
      );
      await dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
         VALUES ($1, $2, $3, $4, $5, 'measured', $6, 'claude-code', 'open')`,
        [session, id, project, userId, hostId, `m-${session.slice(0, 8)}`],
      );
    }

    const attention = (org: string, session: string, user: string, hour: string, open: number) =>
      dataSource.query(
        `INSERT INTO "session_attention"
           ("spanId", "hourStart", "organizationId", "userId", "sessionId", "openSeconds", "attendedSeconds")
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [randomUUID(), hour, org, user, session, open, Math.floor(open / 2)],
      );
    // 18:00Z is 23:30 on the 4th in Kolkata; 18:30Z would be the 5th, but no
    // hour starts there on the UTC clock, so 19:00Z is the first hour after.
    await attention(organizationId, sessionId, userId, '2026-12-04T18:00:00Z', 600);
    await attention(organizationId, sessionId, userId, '2026-12-04T19:00:00Z', 60);
    // 18:00Z on the 3rd is 23:30 on the 3rd: before the range.
    await attention(organizationId, sessionId, userId, '2026-12-03T18:00:00Z', 70);
    // Another person's time on the same session, and another workspace's.
    await attention(organizationId, sessionId, otherUserId, '2026-12-04T10:00:00Z', 80);
    await attention(otherOrganizationId, otherSessionId, userId, '2026-12-04T10:00:00Z', 90);

    const tokens = (org: string, session: string, source: string, hour: string, input: number) =>
      dataSource.query(
        `INSERT INTO "session_token_usage"
           ("organizationId", "sessionId", "source", "hourStart", "model", "messages",
            "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
         VALUES ($1, $2, $3, $4, 'claude-opus-5-5', 1, $5, 1, 2, 3)`,
        [org, session, source, hour, input],
      );
    // Two transcripts of one session in one hour: one row.
    await tokens(organizationId, sessionId, 'main.jsonl', '2026-12-04T10:00:00Z', 100);
    await tokens(organizationId, sessionId, 'agent-1.jsonl', '2026-12-04T10:00:00Z', 20);
    await tokens(otherOrganizationId, otherSessionId, 'main.jsonl', '2026-12-04T10:00:00Z', 5);

    const tool = (name: string, source: string, calls: number, errors: number | null) =>
      dataSource.query(
        `INSERT INTO "session_tool_usage"
           ("organizationId", "sessionId", "source", "hourStart", "tool", "calls", "errors")
         VALUES ($1, $2, $3, '2026-12-04T10:00:00Z', $4, $5, $6)`,
        [organizationId, sessionId, source, name, calls, errors],
      );
    await tool('Bash', 'main.jsonl', 4, 1);
    await tool('Bash', 'agent-1.jsonl', 2, null);
    await tool('Read', 'main.jsonl', 3, null);

    const sample = (
      org: string,
      window: string,
      at: string,
      used: number,
      resetsAt?: string,
      agent = 'claude-code',
    ) =>
      dataSource.query(
        `INSERT INTO "plan_limit_sample"
           ("hostId", "agent", "window", "observedAt", "organizationId", "usedPercent", "resetsAt")
         VALUES ($1, $7, $2, $3, $4, $5, $6)`,
        [hostId, window, at, org, used, resetsAt ?? null, agent],
      );
    // Before the range: only the last of each window's readings in the week before counts.
    await sample(organizationId, 'seven_day', '2026-11-20T10:00:00Z', 1);
    await sample(organizationId, 'seven_day', '2026-12-02T10:00:00Z', 5);
    await sample(organizationId, 'seven_day', '2026-12-03T12:00:00Z', 6);
    await sample(organizationId, 'five_hour', '2026-12-03T17:00:00Z', 40);
    // A window that gives its reset time: the last reading is an idle session's
    // stale 55, so the window's highest, 60, comes too; the 80 is a window
    // that already reset, and is left out.
    await sample(
      organizationId,
      'seven_day',
      '2026-11-29T10:00:00Z',
      80,
      '2026-12-01T00:00:00Z',
      'codex',
    );
    await sample(
      organizationId,
      'seven_day',
      '2026-12-02T09:00:00Z',
      60,
      '2026-12-08T00:00:00Z',
      'codex',
    );
    await sample(
      organizationId,
      'seven_day',
      '2026-12-03T11:00:00Z',
      55,
      '2026-12-08T00:00:00Z',
      'codex',
    );
    // In it, and after it.
    await sample(organizationId, 'seven_day', '2026-12-04T10:00:00Z', 9.5, '2026-12-08T00:00:00Z');
    await sample(organizationId, 'seven_day', '2026-12-04T19:00:00Z', 12);
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it("reads the person's own time, per day of their zone, and nobody else's", async () => {
    const rows = await reader.attentionByDay(range);
    expect(rows).toEqual([
      {
        day: '2026-12-04',
        sessionId,
        projectId,
        hostId,
        agent: 'claude-code',
        openSeconds: 600,
        attendedSeconds: 300,
      },
    ]);
  });

  it("sums a session's transcripts into one row per hour and model, in its zone's day", async () => {
    const rows = await reader.tokensByHour(range);
    expect(rows).toEqual([
      {
        hourStart: Date.parse('2026-12-04T10:00:00Z'),
        day: '2026-12-04',
        // 10:00Z is 15:30 in Kolkata: the clock hour it starts in is 15.
        hourOfDay: 15,
        sessionId,
        projectId,
        hostId,
        agent: 'claude-code',
        model: 'claude-opus-5-5',
        messages: 2,
        inputTokens: 120,
        outputTokens: 2,
        cacheReadTokens: 4,
        cacheWriteTokens: 6,
      },
    ]);
  });

  // A transcript that never said which calls failed leaves them unknown;
  // one that did is summed.
  it('sums tool calls, and the errors only of what reported them', async () => {
    const rows = await reader.toolTotals(range);
    expect(rows.map(({ tool, calls, errors }) => ({ tool, calls, errors }))).toEqual([
      { tool: 'Bash', calls: 6, errors: 1 },
      { tool: 'Read', calls: 3, errors: null },
    ]);
  });

  // The Tools page draws calls day by day per project: the same sums as the
  // totals, cut by the zone's day. Regression: a sum over the project lost
  // the unreported errors' null and drew a 0% failure rate.
  it('sums tool calls per day and project, keeping unreported errors unknown', async () => {
    const rows = await reader.toolsByDay(range);
    expect(rows.map(({ day, tool, calls, errors }) => ({ day, tool, calls, errors }))).toEqual([
      { day: '2026-12-04', tool: 'Bash', calls: 6, errors: 1 },
      { day: '2026-12-04', tool: 'Read', calls: 3, errors: null },
    ]);
  });

  // Regression: the first rise of the range was lost without the reading
  // just before it, and a scan without the week's bound read every sample.
  // Regression: with only the last reading before the range, an idle
  // session's stale figure there set the level, and the next reading charged
  // the whole gap back up to the window's real high (60, 55 | 61 read as 6).
  it("reads the range's plan readings after the last of each window in the week before, and its highest", async () => {
    const rows = await reader.planReadings(range);
    expect(
      rows.map(({ agent, window, observedAt, usedPercent, resetsAt }) => [
        agent,
        window,
        observedAt,
        usedPercent,
        resetsAt,
      ]),
    ).toEqual([
      [
        'codex',
        'seven_day',
        Date.parse('2026-12-02T09:00:00Z'),
        60,
        Date.parse('2026-12-08T00:00:00Z'),
      ],
      [
        'codex',
        'seven_day',
        Date.parse('2026-12-03T11:00:00Z'),
        55,
        Date.parse('2026-12-08T00:00:00Z'),
      ],
      ['claude-code', 'seven_day', Date.parse('2026-12-03T12:00:00Z'), 6, null],
      ['claude-code', 'five_hour', Date.parse('2026-12-03T17:00:00Z'), 40, null],
      [
        'claude-code',
        'seven_day',
        Date.parse('2026-12-04T10:00:00Z'),
        9.5,
        Date.parse('2026-12-08T00:00:00Z'),
      ],
    ]);
  });

  it('bounds the range at midnight in its zone', async () => {
    await expect(reader.bounds(range)).resolves.toEqual({
      start: Date.parse('2026-12-03T18:30:00Z'),
      end: Date.parse('2026-12-04T18:30:00Z'),
    });
  });

  it("names only the workspace's own sessions", async () => {
    const labels = await reader.labels(organizationId, [sessionId, otherSessionId]);
    expect(labels).toEqual([{ sessionId, name: 'measured', projectId, agent: 'claude-code' }]);
  });
});
