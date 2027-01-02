import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { sqlList } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId, ProjectId, SessionId } from '@oppenheimer/shared';
import type { Repository } from 'typeorm';
import {
  type ActivityEvent,
  type ActivitySession,
  SESSION_ACTIVITY_KINDS,
} from '../domain/activity/session-activity.policy';
import { ENDED_SESSION_STATES, READABLE_AGENT_STATES } from '../domain/session-state.policy';
import { type Row, SessionAnalyticsMapper, type SessionKeyRow } from './session-analytics.mapper';
import type {
  PlanLimitReading,
  SessionAnalyticsRange,
  SessionAnalyticsReader,
  SessionAttentionDay,
  SessionLabel,
  SessionTokenHour,
  SessionToolDay,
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

/** Sessions `activity` reads at a time, each batch with its events. */
const ACTIVITY_BATCH = 500;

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
    const rows: SessionKeyRow[] = await this.tokens.query(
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
    const rows: SessionKeyRow[] = await this.tokens.query(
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
    const rows: SessionKeyRow[] = await this.tokens.query(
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

  async toolsByDay(range: SessionAnalyticsRange): Promise<SessionToolDay[]> {
    if (range.from > range.to) return [];
    const rows: Row<{ projectId: ProjectId }>[] = await this.tokens.query(
      `SELECT to_char(u."hourStart" AT TIME ZONE $2, 'YYYY-MM-DD') AS "day", s."projectId" AS "projectId",
              u."tool" AS "tool", sum(u."calls") AS "calls", sum(u."errors") AS "errors"
         FROM "session_tool_usage" u
         JOIN "work_session" s ON s."organizationId" = u."organizationId" AND s."id" = u."sessionId"
        WHERE u."organizationId" = $1
          AND u."hourStart" >= ${FROM} AND u."hourStart" < ${TO}
        GROUP BY 1, s."projectId", u."tool"
        ORDER BY 1, 2, 3`,
      [range.organizationId, range.timeZone, range.from, range.to],
    );
    return rows.map((row) => SessionAnalyticsMapper.toToolDay(row));
  }

  async planReadings(range: SessionAnalyticsRange): Promise<PlanLimitReading[]> {
    if (range.from > range.to) return [];
    // The readings in the range; and from the week before it (a week bounds
    // the scan, and is the longest window), each series' last reading and the
    // highest of its newest window, so a stale figure an idle session wrote
    // last does not set where the first rise starts. Reset times within five
    // minutes are one window, as the policy reads them.
    const rows: Row<{ hostId: HostId }>[] = await this.tokens.query(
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

  async activity(
    range: SessionAnalyticsRange,
    projectId: ProjectId | null,
  ): Promise<ActivitySession[]> {
    if (range.from > range.to) return [];
    const sessions: ActivitySession[] = [];
    // Every session counts, so the read walks them a batch at a time: the
    // events query takes one batch's ids, never the range's whole list. Keyed
    // by id, so a session that logs mid-read is neither skipped nor read twice.
    let after: string | null = null;
    for (;;) {
      const batch = await this.activityBatch(range, projectId, after);
      sessions.push(...(await this.withEvents(range, batch)));
      const last = batch.at(-1);
      if (batch.length < ACTIVITY_BATCH || !last) return sessions;
      after = last.sessionId;
    }
  }

  private async activityBatch(
    range: SessionAnalyticsRange,
    projectId: ProjectId | null,
    after: string | null,
  ): Promise<ActivitySession[]> {
    // A session lived in the range if it was requested in it, logged anything
    // in it, or is still running an agent last seen at work or at its prompt,
    // whose span then runs through the range with nothing logged.
    const sessionRows: SessionKeyRow[] = await this.tokens.query(
      `SELECT s."id" AS "sessionId", s."projectId" AS "projectId", s."hostId" AS "hostId",
              s."agent" AS "agent", s."place" AS "place", s."origin" AS "origin",
              s."createdAt" AS "createdAt",
              CASE WHEN s."state" = 'resolved' THEN s."stoppedAt" END AS "endedAt"
         FROM "work_session" s
        WHERE s."organizationId" = $1
          AND ($5::uuid IS NULL OR s."projectId" = $5::uuid)
          AND ($6::uuid IS NULL OR s."id" > $6::uuid)
          AND s."createdAt" < ${TO}
          AND (s."createdAt" >= ${FROM} OR s."lastEventAt" >= ${FROM}
               OR (s."state" NOT IN (${sqlList(ENDED_SESSION_STATES)}) AND s."stoppedAt" IS NULL
                   AND s."lastObservedState" IN (${sqlList(READABLE_AGENT_STATES)})))
        ORDER BY s."id"
        LIMIT $7`,
      [
        range.organizationId,
        range.timeZone,
        range.from,
        range.to,
        projectId,
        after,
        ACTIVITY_BATCH,
      ],
    );
    return sessionRows.map((row) => SessionAnalyticsMapper.toActivitySession(row));
  }

  private async withEvents(
    range: SessionAnalyticsRange,
    sessions: readonly ActivitySession[],
  ): Promise<ActivitySession[]> {
    if (sessions.length === 0) return [];
    // The last state observed, the last request or retry and the last other
    // lifecycle entry before the range say what was running when it began:
    // all three, because a cancelled cloud run observes its agent at the
    // prompt after its stop, and the stop is what says that idle never ran;
    // and a retry after a run whose agent was seen begins an attempt whose
    // agent was not, whatever lifecycle entry followed it. A heartbeat (the
    // same state observed again, right after itself) is dropped here so a
    // busy agent's log does not cross the wire whole.
    const eventRows: Row<{ sessionId: SessionId }>[] = await this.tokens.query(
      `WITH picked AS (
         SELECT e."sessionId", e."seq", e."kind", e."occurredAt", e."payload"
           FROM "work_session_event" e
          WHERE e."sessionId" = ANY($1::uuid[]) AND e."kind" = ANY($5::text[])
            AND e."occurredAt" >= ${FROM} AND e."occurredAt" < ${TO}
         UNION ALL
         SELECT last.* FROM unnest($1::uuid[]) AS ids("sessionId")
          CROSS JOIN (VALUES ('observed'), ('attempt'), ('lifecycle')) AS pick("group")
          CROSS JOIN LATERAL (
            SELECT e."sessionId", e."seq", e."kind", e."occurredAt", e."payload"
              FROM "work_session_event" e
             WHERE e."sessionId" = ids."sessionId" AND e."kind" = ANY($5::text[])
               AND e."kind" <> 'pull.watched' AND e."occurredAt" < ${FROM}
               AND CASE
                     WHEN e."kind" = 'agent.observed' THEN 'observed'
                     WHEN e."kind" IN ('session.requested', 'session.retry_requested') THEN 'attempt'
                     ELSE 'lifecycle'
                   END = pick."group"
             ORDER BY e."seq" DESC
             LIMIT 1) last
       ), stepped AS (
         SELECT p.*, p."payload"->>'state' AS "state",
                lag(p."kind") OVER w AS "previousKind",
                lag(p."payload"->>'state') OVER w AS "previousState"
           FROM picked p
         WINDOW w AS (PARTITION BY p."sessionId" ORDER BY p."seq")
       )
       SELECT "sessionId", "kind", "occurredAt",
              CASE WHEN "kind" = 'agent.observed' THEN "state" END AS "state",
              CASE WHEN "kind" = 'pull.watched' AND "payload"->>'watch' = 'true'
                   THEN ("payload"->>'githubRepoId') || '#' || ("payload"->>'number') END AS "pull"
         FROM stepped
        WHERE NOT ("kind" = 'agent.observed' AND "previousKind" = 'agent.observed'
                   AND "previousState" IS NOT DISTINCT FROM "state")
        ORDER BY "sessionId", "seq"`,
      [
        sessions.map((session) => session.sessionId),
        range.timeZone,
        range.from,
        range.to,
        [...SESSION_ACTIVITY_KINDS],
      ],
    );
    const events = new Map<string, ActivityEvent[]>();
    for (const row of eventRows) {
      const { sessionId, event } = SessionAnalyticsMapper.toActivityEvent(row);
      const list = events.get(sessionId);
      if (list) list.push(event);
      else events.set(sessionId, [event]);
    }
    return sessions.map((session) => ({
      ...session,
      events: events.get(session.sessionId) ?? [],
    }));
  }

  async labels(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<SessionLabel[]> {
    if (sessionIds.length === 0) return [];
    const rows: Row<{ sessionId: SessionId; projectId: ProjectId }>[] = await this.tokens.query(
      `SELECT "id" AS "sessionId", "name", "projectId", "agent"
         FROM "work_session"
        WHERE "organizationId" = $1 AND "id" = ANY($2::uuid[])`,
      [organizationId, [...sessionIds]],
    );
    return rows.map((row) => SessionAnalyticsMapper.toLabel(row));
  }
}
