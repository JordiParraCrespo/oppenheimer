import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A bot's call spend gets one more purpose, `skill_review`: after a turn with
 * real work, the bot's own model rereads the conversation and saves or fixes
 * a skill. Only the check changes; no row is rewritten.
 */
export class AddBotSkillReviewCallPurpose1797707291885 implements MigrationInterface {
  name = 'AddBotSkillReviewCallPurpose1797707291885';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE bot_model_call DROP CONSTRAINT "CHK_bot_model_call_purpose"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_model_call ADD CONSTRAINT "CHK_bot_model_call_purpose" CHECK (purpose IN ('goal_review', 'summary', 'rule_review', 'dream', 'suggestion', 'auto_review', 'skill_review'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM bot_model_call WHERE purpose = 'skill_review'`);
    await queryRunner.query(
      `ALTER TABLE bot_model_call DROP CONSTRAINT "CHK_bot_model_call_purpose"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_model_call ADD CONSTRAINT "CHK_bot_model_call_purpose" CHECK (purpose IN ('goal_review', 'summary', 'rule_review', 'dream', 'suggestion', 'auto_review'))`,
    );
  }
}
