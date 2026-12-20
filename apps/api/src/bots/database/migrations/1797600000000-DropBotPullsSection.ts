import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The console's Pull requests section is gone, so no bot can show in it: a
 * bot placed there keeps its other sections, and the check no longer admits
 * `pulls`. `down` admits it again but cannot know which bots had it.
 */
export class DropBotPullsSection1797600000000 implements MigrationInterface {
  name = 'DropBotPullsSection1797600000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE bot SET "sections" = array_remove("sections", 'pulls') WHERE 'pulls' = ANY("sections")`,
    );
    await queryRunner.query(`ALTER TABLE bot DROP CONSTRAINT "CHK_bot_sections"`);
    await queryRunner.query(
      `ALTER TABLE bot ADD CONSTRAINT "CHK_bot_sections" CHECK ("sections" <@ ARRAY['sessions', 'automations', 'plan']::character varying(16)[])`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot DROP CONSTRAINT "CHK_bot_sections"`);
    await queryRunner.query(
      `ALTER TABLE bot ADD CONSTRAINT "CHK_bot_sections" CHECK ("sections" <@ ARRAY['sessions', 'automations', 'plan', 'pulls']::character varying(16)[])`,
    );
  }
}
