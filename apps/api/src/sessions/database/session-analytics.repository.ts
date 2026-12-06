import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SessionAnalyticsMapper } from '../session-analytics.mapper';
import type {
  PlanLimitReading,
  SessionAnalyticsRange,
  SessionAnalyticsReader,
  SessionAttentionDay,
  SessionLabel,
  SessionTokenHour,
  SessionToolTotal,
} from './session-analytics.repository.port';
import { SessionTokenUsageOrmEntity } from './session-token-usage.orm-entity';

/**
 * Starts of the range, as SQL over `$2` (zone), `$3` (first day) and `$4` (last
 * day): the local midnight that starts `from` and the one after `to`, so a day
 * is what the zone says it is, 23 or 25 hours across a DST change included.
 */
const FROM = `($3::date)::timestamp AT TIME ZONE $2`;
const TO = `($4::date + 1)::timestamp AT TIME ZONE $2`;

/** The session columns every row carries, joined on `work_session`'s composite key. */
const SESSION_COLUMNS = `s."id" AS "sessionId", s."projectId" AS "projectId", s."hostId" AS "hostId", s."agent" AS "agent"`;

/**
 * The analytics aggregates, one statement each. The meter's tables and
 * `session_attention` hold hourly rows; each statement filters the tenant and
 * the range through its `(organizationId, hourStart)` index and reads an
 * hour's day as the day it starts in, in the range's zone (`hourStart AT TIME
 * ZONE`), so in a zone off the hour by 30 or 45 minutes an hour across
 * midnight counts in the day it starts.
 */
@Injectable()
export class SessionAnalyticsRepository implements SessionAnalyticsReader {
  constructor(
    @InjectRepository(SessionTokenUsageOrmEntity)
    private readonly tokens: Repository<SessionTokenUsageOrmEntity>,
  ) {}

  async attentionByDay(range: SessionAnalyticsRange): Promise<SessionAttentionDay[]> {
    if (range.from > range.to) return [];
    const rows: unknown[] = await this.tokens.query(
      `SELECT to_char(a."hourStart" AT TIME ZONE $2, 'YYYY-MM-DD') AS "day", ${SESSION_COLUMNS},
              sum(a."openSeconds") AS "openSeconds", sum(a."attendedSeconds") AS "attendedSeconds"
         FROM "session_attention" a
         JOIN "work_session" s ON s."organizationId" = a."organizationId" AND s."id" = a."sessionId"
        WHERE a."organizationId" = $1 AND a."userId" = $5
          AND a."hourStart" >= ${FROM} AND a."hourStart" < ${TO}
        GROUP BY 1, s."id"
        ORDER BY 1, 2`,
      [range.organizationId, range.timeZone, range.from, range.to, range.userId],
    );
    return rows.map((row) => SessionAnalyticsMapper.toAttentionDay(row));
  }

  async tokensByHour(range: SessionAnalyticsRange): Promise<SessionTokenHour[]> {
    if (range.from > range.to) return [];
    const rows: unknown[] = await this.tokens.query(
      `SELECT t."hourStart" AS "hourStart", to_char(t."hourStart" AT TIME ZONE $2, 'YYYY-MM-DD') AS "day",
              extract(hour FROM t."hourStart" AT TIME ZONE $2)::integer AS "hourOfDay",
              ${SESSION_COLUMNS}, t."model" AS "model",
              sum(t."messages") AS "messages", sum(t."inputTokens") AS "inputTokens",
              sum(t."outputTokens") AS "outputTokens", sum(t."cacheReadTokens") AS "cacheReadTokens",
              sum(t."cacheWriteTokens") AS "cacheWriteTokens"
         FROM "session_token_usage" t
         JOIN "work_session" s ON s."organizationId" = t."organizationId" AND s."id" = t."sessionId"
        WHERE t."organizationId" = $1
          AND t."hourStart" >= ${FROM} AND t."hourStart" < ${TO}
        GROUP BY t."hourStart", s."id", t."model"
        ORDER BY t."hourStart", s."id", t."model"`,
      [range.organizationId, range.timeZone, range.from, range.to],
    );
    return rows.map((row) => SessionAnalyticsMapper.toTokenHour(row));
  }

  async toolTotals(range: SessionAnalyticsRange): Promise<SessionToolTotal[]> {
    if (range.from > range.to) return [];
    const rows: unknown[] = await this.tokens.query(
      `SELECT ${SESSION_COLUMNS}, u."tool" AS "tool", sum(u."calls") AS "calls", sum(u."errors") AS "errors"
         FROM "session_tool_usage" u
         JOIN "work_session" s ON s."organizationId" = u."organizationId" AND s."id" = u."sessionId"
        WHERE u."organizationId" = $1
          AND u."hourStart" >= ${FROM} AND u."hourStart" < ${TO}
        GROUP BY s."id", u."tool"
        ORDER BY s."id", u."tool"`,
      [range.organizationId, range.timeZone, range.from, range.to],
    );
    return rows.map((row) => SessionAnalyticsMapper.toToolTotal(row));
  }

  async planReadings(range: SessionAnalyticsRange): Promise<PlanLimitReading[]> {
    if (range.from > range.to) return [];
    // The readings in the range; and from the week before it (a week bounds
    // the scan, and is the longest window), each series' last reading and the
    // highest of its newest window, so a stale figure an idle session wrote
    // last does not set where the first rise starts. Reset times within five
    // minutes are one window, as the policy reads them.
    const rows: unknown[] = await this.tokens.query(
      `(SELECT "hostId", "agent", "window", "observedAt", "usedPercent", "resetsAt"
          FROM "plan_limit_sample"
         WHERE "organizationId" = $1 AND "observedAt" >= ${FROM} AND "observedAt" < ${TO})
       UNION ALL
       (SELECT DISTINCT ON ("hostId", "agent", "window") "hostId", "agent", "window", "observedAt", "usedPercent", "resetsAt"
          FROM "plan_limit_sample"
         WHERE "organizationId" = $1
           AND "observedAt" < ${FROM} AND "observedAt" >= ${FROM} - interval '7 days'
         ORDER BY "hostId", "agent", "window", "observedAt" DESC)
       UNION ALL
       (SELECT DISTINCT ON ("hostId", "agent", "window") "hostId", "agent", "window", "observedAt", "usedPercent", "resetsAt"
          FROM (SELECT *, max("resetsAt") OVER (PARTITION BY "hostId", "agent", "window") AS "newestReset"
                  FROM "plan_limit_sample"
                 WHERE "organizationId" = $1
                   AND "observedAt" < ${FROM} AND "observedAt" >= ${FROM} - interval '7 days') before
         WHERE "resetsAt" >= "newestReset" - interval '5 minutes'
         ORDER BY "hostId", "agent", "window", "usedPercent" DESC, "observedAt" DESC)
       ORDER BY 4`,
      [range.organizationId, range.timeZone, range.from, range.to],
    );
    return rows.map((row) => SessionAnalyticsMapper.toPlanReading(row));
  }

  async bounds(range: SessionAnalyticsRange): Promise<{ start: number; end: number }> {
    const [row]: unknown[] = await this.tokens.query(
      `SELECT ($2::date)::timestamp AT TIME ZONE $1 AS "start",
              ($3::date + 1)::timestamp AT TIME ZONE $1 AS "end"`,
      [range.timeZone, range.from, range.to],
    );
    return SessionAnalyticsMapper.toBounds(row);
  }

  async labels(organizationId: string, sessionIds: readonly string[]): Promise<SessionLabel[]> {
    if (sessionIds.length === 0) return [];
    const rows: unknown[] = await this.tokens.query(
      `SELECT "id" AS "sessionId", "name", "projectId", "agent"
         FROM "work_session"
        WHERE "organizationId" = $1 AND "id" = ANY($2::uuid[])`,
      [organizationId, [...sessionIds]],
    );
    return rows.map((row) => SessionAnalyticsMapper.toLabel(row));
  }
}
