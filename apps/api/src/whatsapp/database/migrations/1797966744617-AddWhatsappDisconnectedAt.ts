import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a paired WhatsApp number was lost: what the Inbox says, and what tells
 * one loss from the next.
 *
 * Read with the row; no index. A nullable timestamp with no default: added
 * without a rewrite, then one backfill of what is lost already, whose last
 * write is the nearest record of when.
 */
export class AddWhatsappDisconnectedAt1797966744617 implements MigrationInterface {
  name = 'AddWhatsappDisconnectedAt1797966744617';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE whatsapp_account ADD COLUMN "disconnectedAt" TIMESTAMPTZ`);
    await queryRunner.query(
      `UPDATE whatsapp_account SET "disconnectedAt" = "updatedAt" WHERE "phone" IS NOT NULL AND "status" IN ('logged_out', 'unlinked')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE whatsapp_account DROP COLUMN "disconnectedAt"`);
  }
}
