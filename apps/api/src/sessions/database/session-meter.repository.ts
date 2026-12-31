import { Injectable } from '@nestjs/common';
import type { HostId, OrganizationId, SessionId } from '@oppenheimer/shared';
import { PLAN_LIMIT_WINDOWS, type UsageReportedPayload } from '@oppenheimer/shared/protocol';
import { DataSource, type EntityManager } from 'typeorm';
import type { SessionMeterRepositoryPort } from './session-meter.repository.port';

/** How long a plan window's readings are kept (the migration's header). */
const PLAN_LIMIT_RETENTION = '400 days';
/** The most readings one write's retention pass deletes. */
const PLAN_LIMIT_RETENTION_BATCH = 500;

const seconds = (unix: number) => new Date(unix * 1000).toISOString();

/** The buckets a report says are empty, and the usage table they are in. */
interface EmptiedBuckets {
  table: 'session_token_usage' | 'session_tool_usage';
  /** The key's last column: what `name` is matched on. */
  nameColumn: 'model' | 'tool';
  organizationId: OrganizationId;
  sessionId: SessionId;
  counting: number;
  emptied: { source: string; hour: number; name: string }[];
}

@Injectable()
export class SessionMeterRepository implements SessionMeterRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  recordForHost(
    hostId: HostId,
    sessionId: SessionId,
    report: UsageReportedPayload,
  ): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const [session]: { organizationId: OrganizationId; agent: string }[] = await manager.query(
        `SELECT "organizationId", "agent" FROM "work_session" WHERE "id" = $1 AND "hostId" = $2 FOR KEY SHARE`,
        [sessionId, hostId],
      );
      if (!session) return false;
      await this.writeTokens(manager, session.organizationId, sessionId, report);
      await this.writeTools(manager, session.organizationId, sessionId, report);
      await this.writeLimits(manager, hostId, session, report.limits);
      return true;
    });
  }

  /**
   * Q1 on PK_session_token_usage. Counted the same way, a row moves only when
   * a total grew; counted a newer way, it is replaced, or removed by a zero.
   */
  private async writeTokens(
    manager: EntityManager,
    organizationId: OrganizationId,
    sessionId: SessionId,
    { counting, tokens: buckets }: UsageReportedPayload,
  ): Promise<void> {
    await this.removeEmptied(manager, {
      table: 'session_token_usage',
      nameColumn: 'model',
      organizationId,
      sessionId,
      counting,
      emptied: buckets
        .filter((b) => b.messages === 0)
        .map((b) => ({ source: b.source, hour: b.hour, name: b.model })),
    });
    const tokens = buckets.filter((b) => b.messages > 0);
    if (tokens.length === 0) return;
    await manager.query(
      `INSERT INTO "session_token_usage" AS t
         ("organizationId", "sessionId", "source", "hourStart", "model",
          "messages", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "counting")
       SELECT $1, $2, b.*, $11::smallint FROM unnest(
         $3::varchar[], $4::timestamptz[], $5::varchar[],
         $6::integer[], $7::bigint[], $8::bigint[], $9::bigint[], $10::bigint[]) AS b
       ON CONFLICT ON CONSTRAINT "PK_session_token_usage" DO UPDATE SET
         "messages" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."messages" ELSE GREATEST(t."messages", EXCLUDED."messages") END,
         "inputTokens" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."inputTokens" ELSE GREATEST(t."inputTokens", EXCLUDED."inputTokens") END,
         "outputTokens" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."outputTokens" ELSE GREATEST(t."outputTokens", EXCLUDED."outputTokens") END,
         "cacheReadTokens" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."cacheReadTokens" ELSE GREATEST(t."cacheReadTokens", EXCLUDED."cacheReadTokens") END,
         "cacheWriteTokens" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."cacheWriteTokens" ELSE GREATEST(t."cacheWriteTokens", EXCLUDED."cacheWriteTokens") END,
         "counting" = EXCLUDED."counting",
         "updatedAt" = now()
       WHERE EXCLUDED."counting" > t."counting" OR EXCLUDED."counting" = t."counting" AND (
          EXCLUDED."messages" > t."messages" OR EXCLUDED."inputTokens" > t."inputTokens"
          OR EXCLUDED."outputTokens" > t."outputTokens" OR EXCLUDED."cacheReadTokens" > t."cacheReadTokens"
          OR EXCLUDED."cacheWriteTokens" > t."cacheWriteTokens")`,
      [
        organizationId,
        sessionId,
        tokens.map((b) => b.source),
        tokens.map((b) => seconds(b.hour)),
        tokens.map((b) => b.model),
        tokens.map((b) => b.messages),
        tokens.map((b) => b.inputTokens),
        tokens.map((b) => b.outputTokens),
        tokens.map((b) => b.cacheReadTokens),
        tokens.map((b) => b.cacheWriteTokens),
        counting,
      ],
    );
  }

  /**
   * Q1 on PK_session_tool_usage, as `writeTokens`. `GREATEST` skips a null, so
   * a report that does not say which calls failed never clears a count one did.
   */
  private async writeTools(
    manager: EntityManager,
    organizationId: OrganizationId,
    sessionId: SessionId,
    { counting, tools: buckets }: UsageReportedPayload,
  ): Promise<void> {
    await this.removeEmptied(manager, {
      table: 'session_tool_usage',
      nameColumn: 'tool',
      organizationId,
      sessionId,
      counting,
      emptied: buckets
        .filter((b) => b.calls === 0)
        .map((b) => ({ source: b.source, hour: b.hour, name: b.tool })),
    });
    const tools = buckets.filter((b) => b.calls > 0);
    if (tools.length === 0) return;
    await manager.query(
      `INSERT INTO "session_tool_usage" AS t
         ("organizationId", "sessionId", "source", "hourStart", "tool", "calls", "errors", "counting")
       SELECT $1, $2, b.*, $8::smallint FROM unnest(
         $3::varchar[], $4::timestamptz[], $5::varchar[], $6::integer[], $7::integer[]) AS b
       ON CONFLICT ON CONSTRAINT "PK_session_tool_usage" DO UPDATE SET
         "calls" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."calls" ELSE GREATEST(t."calls", EXCLUDED."calls") END,
         "errors" = CASE WHEN EXCLUDED."counting" > t."counting" THEN EXCLUDED."errors" ELSE GREATEST(t."errors", EXCLUDED."errors") END,
         "counting" = EXCLUDED."counting",
         "updatedAt" = now()
       WHERE EXCLUDED."counting" > t."counting" OR EXCLUDED."counting" = t."counting" AND (
          EXCLUDED."calls" > t."calls" OR EXCLUDED."errors" > COALESCE(t."errors", -1))`,
      [
        organizationId,
        sessionId,
        tools.map((b) => b.source),
        tools.map((b) => seconds(b.hour)),
        tools.map((b) => b.tool),
        tools.map((b) => b.calls),
        tools.map((b) => b.errors ?? null),
        counting,
      ],
    );
  }

  /**
   * The stored buckets a newer way of counting found empty, by the usage
   * table's primary key. One counted the same way or a newer one stays.
   */
  private async removeEmptied(
    manager: EntityManager,
    { table, nameColumn, organizationId, sessionId, counting, emptied }: EmptiedBuckets,
  ): Promise<void> {
    if (emptied.length === 0) return;
    await manager.query(
      `DELETE FROM "${table}" t
        USING unnest($3::varchar[], $4::timestamptz[], $5::varchar[]) AS b("source", "hourStart", "name")
        WHERE t."organizationId" = $1 AND t."sessionId" = $2 AND t."source" = b."source"
          AND t."hourStart" = b."hourStart" AND t."${nameColumn}" = b."name" AND t."counting" < $6`,
      [
        organizationId,
        sessionId,
        emptied.map((b) => b.source),
        emptied.map((b) => seconds(b.hour)),
        emptied.map((b) => b.name),
        counting,
      ],
    );
  }

  /**
   * Q5 on PK_plan_limit_sample: a reading sent twice lands once. Then the
   * host's readings past retention, a bounded batch picked through the key:
   * the host's agents one probe each, then each agent's and window's oldest
   * readings. `observedAt` is the key's last column, so without the two before
   * it every reading the host keeps is walked, on nearly every report.
   */
  private async writeLimits(
    manager: EntityManager,
    hostId: HostId,
    session: { organizationId: OrganizationId; agent: string },
    limits: UsageReportedPayload['limits'],
  ): Promise<void> {
    if (limits.length === 0) return;
    await manager.query(
      `INSERT INTO "plan_limit_sample"
         ("hostId", "agent", "window", "observedAt", "organizationId", "usedPercent", "resetsAt")
       SELECT $1, $2, b."window", b."observedAt", $3, b."usedPercent", b."resetsAt" FROM unnest(
         $4::varchar[], $5::timestamptz[], $6::numeric[], $7::timestamptz[])
         AS b("window", "observedAt", "usedPercent", "resetsAt")
       ON CONFLICT ON CONSTRAINT "PK_plan_limit_sample" DO NOTHING`,
      [
        hostId,
        session.agent,
        session.organizationId,
        limits.map((l) => l.window),
        limits.map((l) => seconds(l.observedAt)),
        limits.map((l) => l.usedPercent),
        limits.map((l) => (l.resetsAt === undefined ? null : seconds(l.resetsAt))),
      ],
    );
    await manager.query(
      `WITH RECURSIVE agents AS (
         (SELECT "agent" FROM "plan_limit_sample" WHERE "hostId" = $1 ORDER BY "agent" LIMIT 1)
         UNION ALL
         SELECT (SELECT s."agent" FROM "plan_limit_sample" s
                  WHERE s."hostId" = $1 AND s."agent" > agents."agent"
                  ORDER BY s."agent" LIMIT 1)
           FROM agents WHERE agents."agent" IS NOT NULL
       )
       DELETE FROM "plan_limit_sample" WHERE ctid = ANY (ARRAY(
         SELECT old.ctid
           FROM agents
           CROSS JOIN unnest($4::varchar[]) AS kept("window")
           CROSS JOIN LATERAL (
             SELECT s.ctid FROM "plan_limit_sample" s
              WHERE s."hostId" = $1 AND s."agent" = agents."agent" AND s."window" = kept."window"
                AND s."observedAt" < now() - $2::interval
              ORDER BY s."observedAt" LIMIT $3) old
          LIMIT $3))`,
      [hostId, PLAN_LIMIT_RETENTION, PLAN_LIMIT_RETENTION_BATCH, PLAN_LIMIT_WINDOWS],
    );
  }
}
