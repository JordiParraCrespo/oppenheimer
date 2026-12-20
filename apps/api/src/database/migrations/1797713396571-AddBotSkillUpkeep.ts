import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A bot's skills get a curator (issue #1342, "Skills: upkeep in the engine"):
 * while the bot is idle, once a day at most, it archives the bot's skills
 * that went unused for 90 days and merges the ones that say the same thing, and never
 * deletes one. It spans two modules' tables, so it lives here.
 *
 * `bot_skill` (bots):
 * - `pinned`: the person keeps the skill out of the curator's hands. A fact,
 *   not a state with a time: nobody asks when it was pinned.
 * - `archivedAt`: when the curator (or the person) put the skill away. An
 *   archived skill is not listed to the model, cannot be run as a command and
 *   is shown in Settings with Restore. A timestamp, since when it went is
 *   what the person reads. It keeps its row and its name: restoring clears
 *   the column. Archived skills still count toward the bot's 50, so the table
 *   stays bounded; the person frees room by deleting one.
 * - `lastUsedAt`: when `use_skill` read it, a slash command ran it, or it was
 *   brought back. Backfilled to the deploy for every skill there is, so the
 *   first curation archives nothing: a skill used the day before the deploy
 *   has no record of it, and the curator waits its full window from here.
 * - `commandRunAt`: when the person last ran it as `/<name>`. A skill the
 *   person runs is theirs to keep, so the curator never archives it.
 * - `mergedInto`: the skill a merge archived it into, for Settings to say so;
 *   null for one archived as unused or by hand. A name, not a key: a rename
 *   of the kept skill leaves it saying the old name, which is what it was.
 * - `CHK_bot_skill_pinned_not_archived`: a pinned skill is one the person
 *   keeps in use, so it is never archived; pinning an archived one restores it.
 *
 * No new index on `bot_skill`: every read is one bot's skills, at most 50
 * rows, served by `UQ_bot_skill_name` ("organizationId", "botId", "name"):
 *   Q1 a turn's skills, not archived       → UQ_bot_skill_name, then a filter
 *   Q2 Settings' list, archived included   → UQ_bot_skill_name
 *   Q3 the curator's candidates            → UQ_bot_skill_name, then a filter
 *   Q4 a skill marked used, by name        → UQ_bot_skill_name
 * `lastUsedAt` is in no index, so the write a use makes stays a HOT update.
 *
 * `bot` (bots):
 * - `skillsCuratedAt`: when the curator's day was last claimed; null before
 *   the first. Claimed by one conditional `UPDATE`, so of two turns ending at
 *   once one stages the curation. Not on `bot_memory_dream`: that row's
 *   `createdAt` is where the dream counts memory writes from, and the console
 *   reads it as the last dream, so a row the curator made would skew both.
 *   Written once a day at most, and in no index, so it costs the wide `bot`
 *   row little.
 *
 * `bot_model_call` (bots-chat): one more purpose, `skill_curation`, the
 * curator's call that merges duplicates. Only the check changes.
 */
export class AddBotSkillUpkeep1797713396571 implements MigrationInterface {
  name = 'AddBotSkillUpkeep1797713396571';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_skill" ADD "pinned" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "bot_skill" ADD "archivedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "bot_skill" ADD "lastUsedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`UPDATE "bot_skill" SET "lastUsedAt" = now()`);
    await queryRunner.query(`ALTER TABLE "bot_skill" ADD "commandRunAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "bot_skill" ADD "mergedInto" character varying(32)`);
    await queryRunner.query(
      `ALTER TABLE "bot_skill" ADD CONSTRAINT "CHK_bot_skill_pinned_not_archived" CHECK (NOT ("pinned" AND "archivedAt" IS NOT NULL))`,
    );
    await queryRunner.query(`ALTER TABLE "bot" ADD "skillsCuratedAt" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE bot_model_call DROP CONSTRAINT "CHK_bot_model_call_purpose"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_model_call ADD CONSTRAINT "CHK_bot_model_call_purpose" CHECK (purpose IN ('goal_review', 'summary', 'rule_review', 'dream', 'suggestion', 'auto_review', 'skill_review', 'skill_curation'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM bot_model_call WHERE purpose = 'skill_curation'`);
    await queryRunner.query(
      `ALTER TABLE bot_model_call DROP CONSTRAINT "CHK_bot_model_call_purpose"`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_model_call ADD CONSTRAINT "CHK_bot_model_call_purpose" CHECK (purpose IN ('goal_review', 'summary', 'rule_review', 'dream', 'suggestion', 'auto_review', 'skill_review'))`,
    );
    await queryRunner.query(`ALTER TABLE "bot" DROP COLUMN "skillsCuratedAt"`);
    await queryRunner.query(
      `ALTER TABLE "bot_skill" DROP CONSTRAINT "CHK_bot_skill_pinned_not_archived"`,
    );
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "mergedInto"`);
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "commandRunAt"`);
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "lastUsedAt"`);
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "archivedAt"`);
    await queryRunner.query(`ALTER TABLE "bot_skill" DROP COLUMN "pinned"`);
  }
}
