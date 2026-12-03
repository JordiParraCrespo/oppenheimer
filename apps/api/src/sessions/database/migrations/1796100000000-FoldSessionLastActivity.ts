import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Folded conversation activity columns (`lastActivityAt`, `lastActivitySeq`) on
 * `work_session`, so the backend owns the 30-minute unattended reminder for
 * every live session regardless of agent manifest or turn-end detection.
 *
 * Backfill picks the latest activity entry per session from `work_session_event`:
 * a recorded turn end (`reportHash = 'turn:<seq>'`), or the latest of
 * `session.started`, `session.restarted`, `prompt.first`, `prompt.sent`,
 * `decision.answered`, `session.interacted`, `report.published`, falling back
 * to `work_session."createdAt"` (seq 0) when a row has none.
 */
export class FoldSessionLastActivity1796100000000 implements MigrationInterface {
  name = 'FoldSessionLastActivity1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE work_session ADD COLUMN IF NOT EXISTS "lastActivityAt" timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE work_session ADD COLUMN IF NOT EXISTS "lastActivitySeq" integer`,
    );
    await queryRunner.query(`
      WITH latest_activity AS (
        SELECT DISTINCT ON (e."sessionId")
          e."sessionId",
          e."occurredAt",
          e."seq"
        FROM work_session_event e
        JOIN work_session s ON s."id" = e."sessionId"
        WHERE e."kind" IN (
          'session.started',
          'session.restarted',
          'prompt.first',
          'prompt.sent',
          'decision.answered',
          'session.interacted',
          'report.published'
        )
        OR (
          s."reportHash" LIKE 'turn:%'
          AND e."seq" = substring(s."reportHash" from 6)::integer
        )
        ORDER BY e."sessionId", e."seq" DESC
      )
      UPDATE work_session s
         SET "lastActivityAt" = COALESCE(la."occurredAt", s."reportAt", s."createdAt"),
             "lastActivitySeq" = COALESCE(la."seq", 0)
        FROM (SELECT "id" FROM work_session) target
        LEFT JOIN latest_activity la ON la."sessionId" = target."id"
       WHERE s."id" = target."id"
         AND s."lastActivityAt" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE work_session DROP COLUMN "lastActivitySeq"`);
    await queryRunner.query(`ALTER TABLE work_session DROP COLUMN "lastActivityAt"`);
  }
}
