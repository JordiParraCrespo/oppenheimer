import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Where a bot's urgent notices also go, beside the Inbox (bots.md, `notify`):
 * the owner's own chat on Telegram, WhatsApp or Slack, chosen in its settings.
 * Null, the default, keeps them in the Inbox alone. Read with the bot's row,
 * so it needs no index. A nullable column with no default: added without a
 * rewrite; the check is validated against rows that are all null.
 */
export class AddBotUrgentNotices1795880000001 implements MigrationInterface {
  name = 'AddBotUrgentNotices1795880000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot ADD COLUMN "urgentNoticesTo" varchar(8)`);
    await queryRunner.query(
      `ALTER TABLE bot ADD CONSTRAINT "CHK_bot_urgent_notices_to" CHECK ("urgentNoticesTo" IS NULL OR "urgentNoticesTo" IN ('telegram', 'whatsapp', 'slack'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot DROP CONSTRAINT "CHK_bot_urgent_notices_to"`);
    await queryRunner.query(`ALTER TABLE bot DROP COLUMN "urgentNoticesTo"`);
  }
}
