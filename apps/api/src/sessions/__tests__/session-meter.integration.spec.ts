import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { HostId, SessionId } from '@oppenheimer/shared';
import type { UsageReportedPayload } from '@oppenheimer/shared/protocol';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionMeterRepository } from '../database/session-meter.repository';

/**
 * `SessionMeterRepository.recordForHost` against the schema the migrations
 * build. A runner resends running totals whole, so each column keeps its
 * greatest value: a report replayed, sent out of order or re-read from a
 * shrunk file never lowers or doubles a count, and a report with no error
 * count never clears one. A plan reading lands once. A host writing about a
 * session it does not hold writes nothing.
 */
describe('sessions: the usage meter (integration)', () => {
  let dataSource: DataSource;
  let meter: SessionMeterRepository;
  const organizationId = randomUUID();
  const userId = randomUUID();
  const [hostId, otherHostId] = [newId<HostId>(), newId<HostId>()];
  const sessionId = newId<SessionId>();
  const hour = Date.UTC(2026, 11, 4, 10) / 1000;

  const tokens = (messages: number, output: number) => ({
    source: 'conv-1',
    hour,
    model: 'claude-opus-5-5',
    messages,
    inputTokens: 10,
    outputTokens: output,
    cacheReadTokens: 1000,
    cacheWriteTokens: 200,
  });
  const report = (parts: Partial<UsageReportedPayload>): UsageReportedPayload => ({
    counting: 1,
    tokens: [],
    tools: [],
    limits: [],
    ...parts,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({ type: 'postgres', url: db.url, synchronize: false });
    await dataSource.initialize();
    meter = new SessionMeterRepository(dataSource);

    await dataSource.query(
      `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
       VALUES ($1, $2, 'Jordi', 'Jordi', 'Parra', false)`,
      [userId, `${userId}@example.com`],
    );
    for (const id of [hostId, otherHostId]) {
      await dataSource.query(
        `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
         VALUES ($1, $2, 'devbox', 'key', $3)`,
        [id, userId, randomUUID()],
      );
    }
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    const projectId = randomUUID();
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', 'web')`,
      [projectId, organizationId],
    );
    await dataSource.query(
      `INSERT INTO "work_session"
         ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
       VALUES ($1, $2, $3, $4, $5, 'meter', $6, 'claude-code', 'open')`,
      [sessionId, organizationId, projectId, userId, hostId, `meter-${sessionId.slice(0, 8)}`],
    );
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('keeps the greatest of each running total, whatever order the reports arrive in', async () => {
    await expect(
      meter.recordForHost(hostId, sessionId, report({ tokens: [tokens(2, 200)] })),
    ).resolves.toBe(true);
    await meter.recordForHost(hostId, sessionId, report({ tokens: [tokens(1, 80)] }));
    await meter.recordForHost(hostId, sessionId, report({ tokens: [tokens(2, 200)] }));

    const rows = await dataSource.query(
      `SELECT "messages", "outputTokens"::int AS "outputTokens", "hourStart"
         FROM "session_token_usage" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(rows).toEqual([{ messages: 2, outputTokens: 200, hourStart: new Date(hour * 1000) }]);
  });

  it('never clears a failure count with a report that does not give one', async () => {
    const bash = { source: 'conv-1', hour, tool: 'Bash' };
    await meter.recordForHost(
      hostId,
      sessionId,
      report({ tools: [{ ...bash, calls: 3, errors: 1 }] }),
    );
    await meter.recordForHost(hostId, sessionId, report({ tools: [{ ...bash, calls: 4 }] }));

    const rows = await dataSource.query(
      `SELECT "calls", "errors" FROM "session_tool_usage" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(rows).toEqual([{ calls: 4, errors: 1 }]);
  });

  it('stores a plan reading once, under the session agent', async () => {
    const limit = {
      window: 'five_hour' as const,
      usedPercent: 23.5,
      resetsAt: hour + 3600,
      observedAt: hour + 60,
    };
    await meter.recordForHost(hostId, sessionId, report({ limits: [limit] }));
    await meter.recordForHost(hostId, sessionId, report({ limits: [limit] }));

    const rows = await dataSource.query(
      `SELECT "agent", "usedPercent"::float AS "usedPercent" FROM "plan_limit_sample" WHERE "hostId" = $1`,
      [hostId],
    );
    expect(rows).toEqual([{ agent: 'claude-code', usedPercent: 23.5 }]);
  });

  // Regression: a correction that came out lower lost to the stored total, so
  // a Codex fork's doubled history could never be put right.
  it('replaces a bucket counted a better way, drops an emptied one, and leaves the rest', async () => {
    const at = (source: string, messages: number, output: number) => ({
      ...tokens(messages, output),
      source,
    });
    const tool = (source: string, calls: number, errors: number) => ({
      source,
      hour,
      tool: 'shell',
      calls,
      errors,
    });
    await meter.recordForHost(
      hostId,
      sessionId,
      report({
        tokens: [at('fork', 9, 900), at('copy', 5, 500), at('gone', 3, 300)],
        tools: [tool('fork', 8, 4), tool('copy', 2, 0), tool('gone', 1, 0)],
      }),
    );
    const better = report({
      counting: 2,
      tokens: [at('fork', 2, 20), at('copy', 0, 0)],
      tools: [tool('fork', 1, 0), tool('copy', 0, 0)],
    });
    await meter.recordForHost(hostId, sessionId, better);
    // A replay, and an older way's report arriving late, change nothing.
    await meter.recordForHost(hostId, sessionId, better);
    await meter.recordForHost(hostId, sessionId, report({ tokens: [at('fork', 9, 900)] }));

    const sources = ['fork', 'copy', 'gone'];
    await expect(
      dataSource.query(
        `SELECT "source", "messages", "outputTokens"::int AS "outputTokens" FROM "session_token_usage"
          WHERE "sessionId" = $1 AND "source" = ANY($2) ORDER BY "source"`,
        [sessionId, sources],
      ),
    ).resolves.toEqual([
      { source: 'fork', messages: 2, outputTokens: 20 },
      { source: 'gone', messages: 3, outputTokens: 300 },
    ]);
    await expect(
      dataSource.query(
        `SELECT "source", "calls", "errors" FROM "session_tool_usage"
          WHERE "sessionId" = $1 AND "source" = ANY($2) ORDER BY "source"`,
        [sessionId, sources],
      ),
    ).resolves.toEqual([
      { source: 'fork', calls: 1, errors: 0 },
      { source: 'gone', calls: 1, errors: 0 },
    ]);
  });

  // What breaks this: an agent or a window the retention never visits, which
  // keeps its readings for ever; or one that reaches another host's.
  it('drops the readings past retention of every agent and window of the host, and of no other', async () => {
    await dataSource.query(`DELETE FROM "plan_limit_sample"`);
    await dataSource.query(
      `INSERT INTO "plan_limit_sample" ("organizationId", "hostId", "agent", "window", "observedAt", "usedPercent")
       SELECT $2, host, agent, "window", now() - days * interval '1 day', 10
         FROM unnest($1::uuid[]) AS host
        CROSS JOIN unnest(ARRAY['claude-code', 'codex', 'zcode']) AS agent
        CROSS JOIN unnest(ARRAY['five_hour', 'seven_day']) AS "window"
        CROSS JOIN unnest(ARRAY[1, 401, 402]) AS days`,
      [[hostId, otherHostId], organizationId],
    );
    await meter.recordForHost(
      hostId,
      sessionId,
      report({
        limits: [
          { window: 'five_hour', usedPercent: 1, observedAt: Math.floor(Date.now() / 1000) },
        ],
      }),
    );

    const kept: { hostId: HostId; old: number; recent: number }[] = await dataSource.query(
      `SELECT "hostId", count(*) FILTER (WHERE "observedAt" < now() - interval '300 days')::int AS old,
              count(*) FILTER (WHERE "observedAt" >= now() - interval '300 days')::int AS recent
         FROM "plan_limit_sample" GROUP BY 1`,
    );
    const of = (id: string) => kept.find((row) => row.hostId === id);
    expect(of(hostId)).toMatchObject({ old: 0, recent: 7 });
    expect(of(otherHostId)).toMatchObject({ old: 12, recent: 6 });
  });

  it('writes nothing for a session another host holds', async () => {
    await expect(
      meter.recordForHost(otherHostId, sessionId, report({ tokens: [tokens(9, 900)] })),
    ).resolves.toBe(false);
    const [row] = await dataSource.query(
      `SELECT "messages" FROM "session_token_usage" WHERE "sessionId" = $1`,
      [sessionId],
    );
    expect(row.messages).toBe(2);
  });
});
