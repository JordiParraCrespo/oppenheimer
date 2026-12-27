import { Injectable } from '@nestjs/common';
import { PLAN_LIMIT_WINDOWS, type UsageReportedPayload } from '@oppenheimer/shared/protocol';
import { DataSource, type EntityManager } from 'typeorm';
import type { SessionMeterRepositoryPort } from './session-meter.repository.port';

/** How long a plan window's readings are kept (the migration's header). */
const PLAN_LIMIT_RETENTION = '400 days';
/** The most readings one write's retention pass deletes. */
const PLAN_LIMIT_RETENTION_BATCH = 500;

const seconds = (unix: number) => new Date(unix * 1000).toISOString();

@Injectable()
export class SessionMeterRepository implements SessionMeterRepositoryPort {
  constructor(private readonly dataSource: DataSource) {}

  recordForHost(hostId: string, sessionId: string, report: UsageReportedPayload): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const [session]: { organizationId: string; agent: string }[] = await manager.query(
        `SELECT "organizationId", "agent" FROM "work_session" WHERE "id" = $1 AND "hostId" = $2 FOR KEY SHARE`,
        [sessionId, hostId],
      );
      if (!session) return false;
      await this.writeTokens(manager, session.organizationId, sessionId, report.tokens);
      await this.writeTools(manager, session.organizationId, sessionId, report.tools);
      await this.writeLimits(manager, hostId, session, report.limits);
      return true;
    });
  }

  /** Q1 on PK_session_token_usage; a row moves only when a total grew. */
  private async writeTokens(
    manager: EntityManager,
    organizationId: string,
    sessionId: string,
    tokens: UsageReportedPayload['tokens'],
  ): Promise<void> {
    if (tokens.length === 0) return;
    await manager.query(
      `INSERT INTO "session_token_usage" AS t
         ("organizationId", "sessionId", "source", "hourStart", "model",
          "messages", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens")
       SELECT $1, $2, b.* FROM unnest(
         $3::varchar[], $4::timestamptz[], $5::varchar[],
         $6::integer[], $7::bigint[], $8::bigint[], $9::bigint[], $10::bigint[]) AS b
       ON CONFLICT ON CONSTRAINT "PK_session_token_usage" DO UPDATE SET
         "messages" = GREATEST(t."messages", EXCLUDED."messages"),
         "inputTokens" = GREATEST(t."inputTokens", EXCLUDED."inputTokens"),
         "outputTokens" = GREATEST(t."outputTokens", EXCLUDED."outputTokens"),
         "cacheReadTokens" = GREATEST(t."cacheReadTokens", EXCLUDED."cacheReadTokens"),
         "cacheWriteTokens" = GREATEST(t."cacheWriteTokens", EXCLUDED."cacheWriteTokens"),
         "updatedAt" = now()
       WHERE EXCLUDED."messages" > t."messages" OR EXCLUDED."inputTokens" > t."inputTokens"
          OR EXCLUDED."outputTokens" > t."outputTokens" OR EXCLUDED."cacheReadTokens" > t."cacheReadTokens"
          OR EXCLUDED."cacheWriteTokens" > t."cacheWriteTokens"`,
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
      ],
    );
  }

  /**
   * Q1 on PK_session_tool_usage. `GREATEST` skips a null, so a report that
   * does not say which calls failed never clears a count one did.
   */
  private async writeTools(
    manager: EntityManager,
    organizationId: string,
    sessionId: string,
    tools: UsageReportedPayload['tools'],
  ): Promise<void> {
    if (tools.length === 0) return;
    await manager.query(
      `INSERT INTO "session_tool_usage" AS t
         ("organizationId", "sessionId", "source", "hourStart", "tool", "calls", "errors")
       SELECT $1, $2, b.* FROM unnest(
         $3::varchar[], $4::timestamptz[], $5::varchar[], $6::integer[], $7::integer[]) AS b
       ON CONFLICT ON CONSTRAINT "PK_session_tool_usage" DO UPDATE SET
         "calls" = GREATEST(t."calls", EXCLUDED."calls"),
         "errors" = GREATEST(t."errors", EXCLUDED."errors"),
         "updatedAt" = now()
       WHERE EXCLUDED."calls" > t."calls"
          OR EXCLUDED."errors" > COALESCE(t."errors", -1)`,
      [
        organizationId,
        sessionId,
        tools.map((b) => b.source),
        tools.map((b) => seconds(b.hour)),
        tools.map((b) => b.tool),
        tools.map((b) => b.calls),
        tools.map((b) => b.errors ?? null),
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
    hostId: string,
    session: { organizationId: string; agent: string },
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
