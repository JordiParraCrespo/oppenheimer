import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A person a WhatsApp number answers can ask it to stop writing to them
 *: `stoppedAt` on their chat's
 * grant, set by their "stop" and cleared by their next message. Read only
 * through the grant's row (`UQ_whatsapp_chat_grant_chat`), so it needs no
 * index. A nullable timestamp with no default: added without a rewrite.
 */
export class AddWhatsappChatStop1795890000000 implements MigrationInterface {
  name = 'AddWhatsappChatStop1795890000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE whatsapp_chat_grant ADD COLUMN "stoppedAt" TIMESTAMPTZ`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE whatsapp_chat_grant DROP COLUMN "stoppedAt"`);
  }
}
