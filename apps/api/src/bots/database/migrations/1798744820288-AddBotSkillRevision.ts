import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * How many times a skill's words have been written, so that a person who edits
 * one as a file is refused when the bot rewrote it meanwhile, and what they
 * typed is not saved over what they never read.
 *
 * - The number is the skill's own, not `@VersionColumn`'s `"version"`: a pin,
 *   an archive or a change of who may run it leaves it as it was, and it is
 *   shown to the person as the file's revision.
 * - Every skill starts at 1, those that were rewritten before this too: no
 *   earlier count was kept, and the words that were replaced are not here
 *   either. A history of them would be a table of its own.
 */
export class AddBotSkillRevision1798744820288 implements MigrationInterface {
  name = 'AddBotSkillRevision1798744820288';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "bot_skill"
        ADD COLUMN "revision" integer NOT NULL DEFAULT 1,
        ADD CONSTRAINT "CHK_bot_skill_revision" CHECK ("revision" >= 1)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "revision"`);
  }
}
