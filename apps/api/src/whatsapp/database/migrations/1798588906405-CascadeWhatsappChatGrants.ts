import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An allowed WhatsApp chat goes with its workspace directly, so the workspace
 * can be deleted.
 *
 * A grant that names a bot keeps that bot (`FK_whatsapp_chat_grant_bot`, `NO
 * ACTION`), and went only with its number. Deleting a workspace deletes its bots
 * and its numbers first and what hangs from those after, so the bot was checked
 * while the grant was still there, and the workspace, or its owner's account,
 * could not be deleted. With a key of its own the grant goes in the first step.
 *
 * Not `CASCADE` or a deferred check on the bot's key: deleting only the bot must
 * still be refused, at once (`BOTS_043`).
 *
 * `IDX_whatsapp_chat_grant_account` starts with `"organizationId"` and serves the
 * new cascade. The table is small (at most `WHATSAPP_CHAT_GRANTS_MAX` rows per
 * number), and every row's workspace exists, because its number's does.
 */
export class CascadeWhatsappChatGrants1798588906405 implements MigrationInterface {
  name = 'CascadeWhatsappChatGrants1798588906405';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE whatsapp_chat_grant ADD CONSTRAINT "FK_whatsapp_chat_grant_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE whatsapp_chat_grant DROP CONSTRAINT "FK_whatsapp_chat_grant_organization"`,
    );
  }
}
