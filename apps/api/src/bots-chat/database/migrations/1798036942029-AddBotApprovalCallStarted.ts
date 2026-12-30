import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bot_approval."callStartedAt"`: when a worker began an approved call's one
 * outside write, for a write that takes no key (a GitHub comment). It is set
 * by a conditional `UPDATE` committed before the write is sent, so a retry
 * after a crash finds it and does not send again.
 *
 * Nullable with no default: the table is not rewritten, every stored approval
 * reads as "not begun", and the release before this one keeps working on it.
 * No index: it is read and written only on a row found by its primary key.
 */
export class AddBotApprovalCallStarted1798036942029 implements MigrationInterface {
  name = 'AddBotApprovalCallStarted1798036942029';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_approval" ADD COLUMN "callStartedAt" timestamptz`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_approval" DROP COLUMN "callStartedAt"`);
  }
}
