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
          s."reportHash" ~ '^turn:[0-9]+$'
          AND e."seq"::text = substring(s."reportHash" from 6)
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
