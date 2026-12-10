import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The attended-time idle threshold: `user_settings."attentionIdleSeconds"`,
 * how many seconds without a key press, click or scroll before the console
 * stops counting a person's time on a session as attended. A minute for every
 * account, existing rows included, until the person sets it; 15 to 600, held
 * by a `CHECK` so a hand-edited row cannot make every minute attended.
 *
 * Access pattern: read with the account's other preferences, by its primary
 * key, when the console starts. No index of its own.
 */
export class AddAttentionIdleSetting1796386325811 implements MigrationInterface {
  name = 'AddAttentionIdleSetting1796386325811';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE user_settings ADD COLUMN "attentionIdleSeconds" integer NOT NULL DEFAULT 60`,
    );
    await queryRunner.query(
      `ALTER TABLE user_settings ADD CONSTRAINT "CHK_user_settings_attention_idle" CHECK ("attentionIdleSeconds" BETWEEN 15 AND 600)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE user_settings DROP CONSTRAINT "CHK_user_settings_attention_idle"`,
    );
    await queryRunner.query(`ALTER TABLE user_settings DROP COLUMN "attentionIdleSeconds"`);
  }
}
