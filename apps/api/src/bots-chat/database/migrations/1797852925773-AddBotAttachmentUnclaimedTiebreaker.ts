import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The chat-image retention sweep pages the images no message carries on
 * `("createdAt", "id")`, resuming each batch after the last row it read, so a
 * file storage keeps refusing never holds back the rows behind it. The
 * unclaimed index ended in `"createdAt"`, so rows sharing a microsecond were
 * sorted above the scan and the cursor's id was only a filter; ending it in
 * `"id"` serves the keyset whole. Same name and predicate: it is the same
 * index for the same query, now with its tiebreaker. Nothing is deployed, so
 * it is rebuilt in the boot transaction.
 */
export class AddBotAttachmentUnclaimedTiebreaker1797852925773 implements MigrationInterface {
  name = 'AddBotAttachmentUnclaimedTiebreaker1797852925773';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_bot_attachment_unclaimed"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_attachment_unclaimed" ON bot_attachment ("createdAt", "id") WHERE "messageId" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_bot_attachment_unclaimed"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_bot_attachment_unclaimed" ON bot_attachment ("createdAt") WHERE "messageId" IS NULL`,
    );
  }
}
