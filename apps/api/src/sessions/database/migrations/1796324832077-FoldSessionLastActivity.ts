import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Folded conversation activity columns (`lastActivityAt`, `lastActivitySeq`) on
 * `work_session`, so the backend owns the 30-minute unattended reminder for
 * every live session regardless of agent manifest or turn-end detection.
 */
export class FoldSessionLastActivity1796324832077 implements MigrationInterface {
  name = 'FoldSessionLastActivity1796324832077';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE work_session ADD COLUMN IF NOT EXISTS "lastActivityAt" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE work_session ADD COLUMN IF NOT EXISTS "lastActivitySeq" integer`,
    );
    await queryRunner.query(`
      WITH observed AS (
        SELECT
          e."sessionId",
          e."occurredAt",
          e."seq",
          e."payload"->>'state' AS state,
          LAG(e."payload"->>'state') OVER (PARTITION BY e."sessionId" ORDER BY e."seq") AS prev_state
        FROM work_session_event e
        WHERE e."kind" = 'agent.observed'
          AND e."payload"->>'state' IN ('working', 'idle', 'blocked', 'done', 'unknown')
      ),
      activity_events AS (
        SELECT e."sessionId", e."occurredAt", e."seq"
        FROM work_session_event e
        WHERE e."kind" IN (
          'session.started',
          'session.restarted',
          'prompt.first',
          'prompt.sent',
          'decision.answered',
          'session.interacted',
          'report.published'
        )
        UNION ALL
        SELECT o."sessionId", o."occurredAt", o."seq"
        FROM observed o
        WHERE (o.prev_state IS NULL OR o.state <> o.prev_state)
          AND (
            o.state IN ('working', 'blocked')
            OR o.prev_state IN ('working', 'blocked')
          )
      ),
      latest_activity AS (
        SELECT DISTINCT ON ("sessionId")
          "sessionId",
          "occurredAt",
          "seq"
        FROM activity_events
        ORDER BY "sessionId", "seq" DESC
      )
      UPDATE work_session s
         SET "lastActivityAt" = COALESCE(la."occurredAt", s."reportAt", s."createdAt"),
             "lastActivitySeq" = COALESCE(la."seq", 0)
        FROM (SELECT "id" FROM work_session) target
        LEFT JOIN latest_activity la ON la."sessionId" = target."id"
       WHERE s."id" = target."id"
         AND s."lastActivityAt" IS NULL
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
        'backfill idle check for live session ' || s."id"::text || ' at activity #' || s."lastActivitySeq",
        'pending',
        s."lastActivityAt" + interval '30 minutes'
      FROM work_session s
      WHERE s."state" = 'open'
        AND s."stoppedAt" IS NULL
        AND s."closeRequestedAt" IS NULL
        AND (s."lastObservedState" IS NULL OR s."lastObservedState" NOT IN ('working', 'blocked'))
        AND s."lastActivityAt" IS NOT NULL
        AND s."lastActivitySeq" IS NOT NULL
        AND s."lastActivityAt" + interval '30 minutes' > now()
        AND NOT EXISTS (
          SELECT 1 FROM outbox_message m
           WHERE m."topic" = 'session-idle-checks'
             AND m."aggregateId" = s."id"::text
             AND m."status" = 'pending'
        )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM outbox_message WHERE topic = 'session-idle-checks' AND status = 'pending'`,
    );
    await queryRunner.query(`ALTER TABLE work_session DROP COLUMN "lastActivitySeq"`);
    await queryRunner.query(`ALTER TABLE work_session DROP COLUMN "lastActivityAt"`);
  }
}
