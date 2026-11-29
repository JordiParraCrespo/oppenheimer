import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a session's last report was left (`reportAt`): the end of its last
 * turn, kept once it is read, so the Inbox reminds of a session left at its
 * prompt whether or not anybody opened it.
 *
 * - Nullable timestamptz: null while no turn has ended.
 * - Backfilled from the log: a turn's report is named after the entry that
 *   ended it (`turn:<seq>`), so its time is that entry's `occurredAt`. A
 *   report published under another name keeps null until the next turn ends.
 */
export class FoldSessionReportAt1795884219477 implements MigrationInterface {
  name = 'FoldSessionReportAt1795884219477';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE work_session ADD COLUMN IF NOT EXISTS "reportAt" timestamptz`,
    );
    await queryRunner.query(`
      UPDATE work_session s SET "reportAt" = e."occurredAt"
        FROM work_session_event e
       WHERE s."reportHash" LIKE 'turn:%'
         AND e."sessionId" = s."id"
         AND e."seq" = substring(s."reportHash" from 6)::integer
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE work_session DROP COLUMN "reportAt"`);
  }
}
