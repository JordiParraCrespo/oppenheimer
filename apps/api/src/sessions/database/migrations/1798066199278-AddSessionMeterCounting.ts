import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How each usage bucket was counted (`counting` of `usage.reported`).
 *
 * A bucket is a running total kept at its greatest (`AddSessionMeter`), so a
 * runner that learns to count a transcript better, and comes out lower, could
 * never correct a row it had already sent. The first case: a forked Codex
 * conversation's file opens with its parent's history, which was counted in
 * both. Each row now says which way it was counted; the write replaces a row
 * counted an older way, drops it when the newer count is zero, keeps the
 * greatest within one way, and leaves a corrected row alone when an older
 * way's report arrives late. A dropped row leaves no trace, so only an older
 * runner put back in place could write it again, until the newer one returns.
 *
 * Every existing row was counted the first way, so the default is the
 * backfill, and a constant default adds the column without rewriting the
 * table. Nothing is deleted here: a row is corrected only when the runner that
 * still has the file reports it again, and a closed session's stays as it is.
 *
 * The write finds its rows on the tables' primary keys, so there is no index.
 */
export class AddSessionMeterCounting1798066199278 implements MigrationInterface {
  name = 'AddSessionMeterCounting1798066199278';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "session_token_usage" ADD COLUMN "counting" smallint NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "session_tool_usage" ADD COLUMN "counting" smallint NOT NULL DEFAULT 1`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "session_tool_usage" DROP COLUMN "counting"`);
    await queryRunner.query(`ALTER TABLE "session_token_usage" DROP COLUMN "counting"`);
  }
}
