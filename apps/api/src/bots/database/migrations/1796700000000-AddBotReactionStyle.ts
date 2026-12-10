import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The flavour of a bot's reactions, picked in Profile: one of
 * `BOT_REACTION_STYLES` in `@oppenheimer/shared`. Null, the default, keeps the
 * everyday ones, so every bot already here reacts as it did. Read with the
 * bot's row, so it needs no index. A nullable column with no default: added
 * without a rewrite; the check is validated against rows that are all null.
 */
export class AddBotReactionStyle1796700000000 implements MigrationInterface {
  name = 'AddBotReactionStyle1796700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot ADD COLUMN "reactionStyle" varchar(16)`);
    await queryRunner.query(
      `ALTER TABLE bot ADD CONSTRAINT "CHK_bot_reaction_style" CHECK ("reactionStyle" IS NULL OR "reactionStyle" IN ('jedi', 'iron_man', 'ninja', 'dragon', 'chef', 'wizard'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot DROP CONSTRAINT "CHK_bot_reaction_style"`);
    await queryRunner.query(`ALTER TABLE bot DROP COLUMN "reactionStyle"`);
  }
}
