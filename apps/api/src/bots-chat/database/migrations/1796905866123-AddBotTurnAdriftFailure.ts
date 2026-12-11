import type { MigrationInterface, QueryRunner } from 'typeorm';

const BEFORE = `'rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'interrupted', 'storage', 'other'`;
const AFTER = `'rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'other'`;

/**
 * The turn's failure kinds gain `adrift`: a turn that made
 * `BOT_TURN_NO_PROGRESS_CALLS` tool calls without a word to the person. A
 * model making varied calls keeps a tool running, so the idle watch never
 * arms, and changes each call, so the loop guard never refuses one; until
 * now such a turn ran until the person pressed Stop.
 *
 * All three tables that keep a turn's failure check it: `bot_turn`, and the
 * ledger's `bot_usage` and `bot_turn_time`, whose failure is `''` rather than
 * null while a row did not fail. No backfill: no turn stopped this way before.
 * Down reads an `adrift` failure as `other`, the kind for one not known.
 */
export class AddBotTurnAdriftFailure1796905866123 implements MigrationInterface {
  name = 'AddBotTurnAdriftFailure1796905866123';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.constrain(queryRunner, AFTER);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "bot_turn" SET "failure" = 'other' WHERE "failure" = 'adrift'`);
    await queryRunner.query(
      `UPDATE "bot_usage" SET "failure" = 'other' WHERE "failure" = 'adrift'`,
    );
    await queryRunner.query(
      `UPDATE "bot_turn_time" SET "failure" = 'other' WHERE "failure" = 'adrift'`,
    );
    await this.constrain(queryRunner, BEFORE);
  }

  private async constrain(queryRunner: QueryRunner, failures: string): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_turn" DROP CONSTRAINT "CHK_bot_turn_failure"`);
    await queryRunner.query(
      `ALTER TABLE "bot_turn" ADD CONSTRAINT "CHK_bot_turn_failure" CHECK ("failure" IS NULL OR "failure" IN (${failures}))`,
    );
    await queryRunner.query(`ALTER TABLE "bot_usage" DROP CONSTRAINT "CHK_bot_usage_failure"`);
    await queryRunner.query(
      `ALTER TABLE "bot_usage" ADD CONSTRAINT "CHK_bot_usage_failure" CHECK (("status" = 'failed') = ("failure" <> '') AND ("failure" = '' OR "failure" IN (${failures})))`,
    );
    await queryRunner.query(
      `ALTER TABLE "bot_turn_time" DROP CONSTRAINT "CHK_bot_turn_time_failure"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bot_turn_time" ADD CONSTRAINT "CHK_bot_turn_time_failure" CHECK (("status" = 'failed') = ("failure" <> '') AND ("failure" = '' OR "failure" IN (${failures})))`,
    );
  }
}
