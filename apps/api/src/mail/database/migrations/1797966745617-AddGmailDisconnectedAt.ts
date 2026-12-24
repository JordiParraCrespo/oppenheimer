import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When Google dropped a Gmail account's grant: what the Inbox says, and what
 * tells one loss from the next.
 *
 * Read with the row; no index. A nullable timestamp with no default: added
 * without a rewrite, then one backfill of what is lost already, whose last
 * write is the nearest record of when.
 */
export class AddGmailDisconnectedAt1797966745617 implements MigrationInterface {
  name = 'AddGmailDisconnectedAt1797966745617';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE gmail_connection ADD COLUMN "disconnectedAt" TIMESTAMPTZ`);
    await queryRunner.query(
      `UPDATE gmail_connection SET "disconnectedAt" = "updatedAt" WHERE "status" = 'revoked'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE gmail_connection DROP COLUMN "disconnectedAt"`);
  }
}
