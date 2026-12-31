import type { MigrationInterface, QueryRunner } from 'typeorm';

const BEFORE = `'rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'other'`;
const AFTER = `'rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'host_blocked', 'other'`;

/**
 * The turn's failure kinds gain `host_blocked`: the bot works in its home on
 * a host whose exec mode is not `full`, so the host refused the turn before
 * it started. Until now it was `other`, a failure with no known cause.
 *
 * All three tables that keep a turn's failure check it: `bot_turn`, and the
 * ledger's `bot_usage` and `bot_turn_time`, whose failure is `''` rather than
 * null while a row did not fail. No backfill: a turn refused before this keeps `other` and the host's words.
 * Down reads a `host_blocked` failure as `other`, the kind for one not known.
 */
export class AddBotTurnHostBlockedFailure1798709802948 implements MigrationInterface {
  name = 'AddBotTurnHostBlockedFailure1798709802948';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.constrain(queryRunner, AFTER);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "bot_turn" SET "failure" = 'other' WHERE "failure" = 'host_blocked'`,
    );
    // The failure is in this table's key, so a bucket goes into the one for `other` where that hour has both.
    await queryRunner.query(`
      INSERT INTO "bot_usage"
        ("organizationId", "botId", "hourStart", "origin", "status", "failure", "provider", "model",
         "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens",
         "createdAt", "updatedAt")
      SELECT "organizationId", "botId", "hourStart", "origin", "status", 'other', "provider", "model",
             "turns", "messages", "activeMs", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens",
             "createdAt", "updatedAt"
      FROM "bot_usage" WHERE "failure" = 'host_blocked'
      ON CONFLICT ON CONSTRAINT "PK_bot_usage" DO UPDATE SET
        "turns" = "bot_usage"."turns" + EXCLUDED."turns",
        "messages" = "bot_usage"."messages" + EXCLUDED."messages",
        "activeMs" = "bot_usage"."activeMs" + EXCLUDED."activeMs",
        "inputTokens" = "bot_usage"."inputTokens" + EXCLUDED."inputTokens",
        "outputTokens" = "bot_usage"."outputTokens" + EXCLUDED."outputTokens",
        "cacheReadTokens" = "bot_usage"."cacheReadTokens" + EXCLUDED."cacheReadTokens",
        "cacheWriteTokens" = "bot_usage"."cacheWriteTokens" + EXCLUDED."cacheWriteTokens",
        "updatedAt" = GREATEST("bot_usage"."updatedAt", EXCLUDED."updatedAt")`);
    await queryRunner.query(`DELETE FROM "bot_usage" WHERE "failure" = 'host_blocked'`);
    await queryRunner.query(
      `UPDATE "bot_turn_time" SET "failure" = 'other' WHERE "failure" = 'host_blocked'`,
    );
    await this.constrain(queryRunner, BEFORE);
  }

  private async constrain(queryRunner: QueryRunner, failures: string): Promise<void> {
    // allow(breaking-migration): each check comes back letting one more value in, so all the previous release writes still passes.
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
