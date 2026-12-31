import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import type { Repository } from 'typeorm';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import type {
  FollowedPull,
  SessionEnding,
  SessionPullActivityReader,
  SessionPullWindow,
  SessionStart,
} from './session-pull-activity.repository.port';
import { WorkSessionEventOrmEntity } from './work-session-event.orm-entity';

const ENDING_KINDS = [SESSION_EVENT_KINDS.STOPPED, SESSION_EVENT_KINDS.CLOSED];

/**
 * The log has no workspace column, so each statement reaches the workspace
 * through `work_session`. The follows start from
 * `IDX_work_session_event_pull_watched`, a partial index over the few
 * `pull.watched` rows, so a range costs those rows and not every log line
 * the workspace's sessions wrote; the endings start from the sessions named.
 */
@Injectable()
export class SessionPullActivityRepository implements SessionPullActivityReader {
  constructor(
    @InjectRepository(WorkSessionEventOrmEntity)
    private readonly events: Repository<WorkSessionEventOrmEntity>,
  ) {}

  async followedPulls(window: SessionPullWindow): Promise<FollowedPull[]> {
    if (window.githubRepoIds.length === 0) return [];
    const rows: { githubRepoId: string; number: number; firstFollowedAt: Date | string }[] =
      await this.events.query(
        `SELECT e."payload"->>'githubRepoId' AS "githubRepoId",
                (e."payload"->>'number')::integer AS "number",
                min(e."occurredAt") AS "firstFollowedAt"
           FROM "work_session_event" e
           JOIN "work_session" s ON s."id" = e."sessionId"
          WHERE e."kind" = $1
            AND e."occurredAt" >= $2 AND e."occurredAt" <= $3
            AND s."organizationId" = $4
            AND e."payload"->>'watch' = 'true'
            AND e."payload"->>'githubRepoId' = ANY($5::text[])
            AND e."payload"->>'number' ~ '^[0-9]{1,9}$'
          GROUP BY 1, 2
          ORDER BY 3, 1, 2`,
        [
          SESSION_EVENT_KINDS.PULL_WATCHED,
          window.from,
          window.to,
          window.organizationId,
          // The payload is JSON text: the ids are matched as its decimal form.
          window.githubRepoIds.map(String),
        ],
      );
    return rows.map((row) => ({
      githubRepoId: Number(row.githubRepoId),
      number: Number(row.number),
      firstFollowedAt: new Date(row.firstFollowedAt),
    }));
  }

  async endings(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<SessionEnding[]> {
    if (sessionIds.length === 0) return [];
    const rows: { sessionId: SessionId; kind: SessionEnding['kind']; occurredAt: Date | string }[] =
      await this.events.query(
        `SELECT e."sessionId" AS "sessionId", e."kind" AS "kind", e."occurredAt" AS "occurredAt"
           FROM "work_session_event" e
           JOIN "work_session" s ON s."id" = e."sessionId"
          WHERE e."sessionId" = ANY($1::uuid[])
            AND s."organizationId" = $2
            AND e."kind" = ANY($3::text[])
          ORDER BY e."occurredAt", e."seq"`,
        [[...sessionIds], organizationId, ENDING_KINDS],
      );
    return rows.map((row) => ({
      sessionId: row.sessionId,
      kind: row.kind,
      occurredAt: new Date(row.occurredAt),
    }));
  }

  async starts(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<SessionStart[]> {
    if (sessionIds.length === 0) return [];
    const rows: { sessionId: SessionId; createdAt: Date | string }[] = await this.events.query(
      `SELECT s."id" AS "sessionId", s."createdAt" AS "createdAt"
         FROM "work_session" s
        WHERE s."id" = ANY($1::uuid[]) AND s."organizationId" = $2`,
      [[...sessionIds], organizationId],
    );
    return rows.map((row) => ({
      sessionId: row.sessionId,
      createdAt: new Date(row.createdAt),
    }));
  }
}
