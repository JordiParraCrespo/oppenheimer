import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Where a bot's owner turns run (`product/design/bots/bot-homes.md`, slice 1):
 * `oppenheimer`, the engine in the API, as every bot has until now, or
 * `host`, one headless Claude Code run in the bot's own folder on its home
 * host. A column on `bot` rather than a side table: it is read once a turn
 * with the rest of the row and written only by an edit. `NOT NULL` with a
 * constant default, so every bot that exists keeps running where it did.
 */
export class AddBotRuntime1797178559079 implements MigrationInterface {
  name = 'AddBotRuntime1797178559079';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bot" ADD COLUMN "runtime" varchar(16) NOT NULL DEFAULT 'oppenheimer'`,
    );
    await queryRunner.query(
      `ALTER TABLE "bot" ADD CONSTRAINT "CHK_bot_runtime" CHECK ("runtime" IN ('oppenheimer', 'host'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot" DROP CONSTRAINT "CHK_bot_runtime"`);
    await queryRunner.query(`ALTER TABLE "bot" DROP COLUMN "runtime"`);
  }
}
