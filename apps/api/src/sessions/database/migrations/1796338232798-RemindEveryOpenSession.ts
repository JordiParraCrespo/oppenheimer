import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Every open session is reminded once it has been quiet past the threshold,
 * whatever its state, unless its agent is working, it is being closed or it is
 * resolved (`session-unattended.policy.ts`). Blocked, stopped, failed and
 * never-ready sessions were left out before.
 *
 * The fold now starts the quiet clock on a session's request, its retried
 * start, its first failure and its first stop. This brings the stored
 * `lastActivityAt`/`lastActivitySeq` of every open session up to what a
 * replay of its log now folds, so the projection stays the log's: the latest
 * of those events wins when it comes after the activity already recorded.
 * A blocked session needs nothing here: entering `blocked` already marked it.
 * Resolved sessions are tombstones nothing reminds, and are left as they are.
 *
 * Then it stages an idle check for each open session that is now eligible and
 * not yet past the default threshold (10 minutes), as `FoldSessionLastActivity`
 * did for idle ones. A session already past it needs no job: the reminder is
 * computed on every read. A deployment with a longer threshold is served by
 * the check itself, which re-reads the setting and reschedules.
 */
export class RemindEveryOpenSession1796338232798 implements MigrationInterface {
  name = 'RemindEveryOpenSession1796338232798';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      WITH lifecycle AS (
        SELECT
          e."sessionId",
          e."seq",
          e."occurredAt",
          e."kind",
          LAG(e."kind") OVER (PARTITION BY e."sessionId" ORDER BY e."seq") AS prev_kind
        FROM work_session_event e
        WHERE e."kind" IN (
          'session.requested',
          'session.retry_requested',
          'session.started',
          'session.restarted',
          'session.failed',
          'session.stopped'
        )
      ),
      marks AS (
        SELECT l."sessionId", l."seq", l."occurredAt"
        FROM lifecycle l
        WHERE l."kind" IN ('session.requested', 'session.retry_requested')
           OR (l."kind" = 'session.failed' AND l.prev_kind IS DISTINCT FROM 'session.failed')
           OR (l."kind" = 'session.stopped' AND l.prev_kind IS DISTINCT FROM 'session.stopped')
      ),
      latest AS (
        SELECT DISTINCT ON ("sessionId") "sessionId", "seq", "occurredAt"
        FROM marks
        ORDER BY "sessionId", "seq" DESC
      )
      UPDATE work_session s
         SET "lastActivityAt" = latest."occurredAt",
             "lastActivitySeq" = latest."seq"
        FROM latest
       WHERE s."id" = latest."sessionId"
         AND s."state" <> 'resolved'
         AND (s."lastActivitySeq" IS NULL OR latest."seq" > s."lastActivitySeq")
    `);
    await queryRunner.query(`
      INSERT INTO outbox_message (
        channel,
        topic,
        "eventName",
        "aggregateId",
        payload,
        reason,
        status,
        "availableAt"
      )
      SELECT
        'queue',
        'session-idle-checks',
        'check-session-idle',
        s."id"::text,
        jsonb_build_object(
          'sessionId', s."id",
          'organizationId', s."organizationId",
          'activitySeq', s."lastActivitySeq"
        ),
        'backfill idle check for open session ' || s."id"::text || ' at activity #' || s."lastActivitySeq",
        'pending',
        s."lastActivityAt" + interval '10 minutes'
      FROM work_session s
      WHERE s."state" <> 'resolved'
        AND s."closeRequestedAt" IS NULL
        AND NOT (
          s."state" <> 'failed'
          AND s."stoppedAt" IS NULL
          AND s."lastObservedState" IS NOT DISTINCT FROM 'working'
        )
        AND s."lastActivityAt" IS NOT NULL
        AND s."lastActivitySeq" IS NOT NULL
        AND s."lastActivityAt" + interval '10 minutes' > now()
        AND NOT EXISTS (
          SELECT 1 FROM outbox_message m
           WHERE m."topic" = 'session-idle-checks'
             AND m."aggregateId" = s."id"::text
             AND m."status" = 'pending'
             AND m."payload"->>'activitySeq' = s."lastActivitySeq"::text
        )
    `);
  }

  public async down(): Promise<void> {
    // The backfilled clocks are what the fold folds; nothing to put back.
  }
}
