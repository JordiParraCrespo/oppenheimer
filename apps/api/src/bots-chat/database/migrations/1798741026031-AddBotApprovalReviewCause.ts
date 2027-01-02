import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bot_approval."reviewCause"`: why a card is up, as the code a client says in
 * its reader's language, beside `"reviewNote"`, which keeps the same in words.
 *
 * Nullable with no default: the table is not rewritten, every stored approval
 * keeps its words alone, and the release before this one keeps working on it.
 * No index: nothing looks a card up by it.
 */
export class AddBotApprovalReviewCause1798741026031 implements MigrationInterface {
  name = 'AddBotApprovalReviewCause1798741026031';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_approval" ADD COLUMN "reviewCause" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_approval" DROP COLUMN "reviewCause"`);
  }
}
