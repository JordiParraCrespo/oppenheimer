import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Where a fact stands in its bot's memory, so that a line the person adds or
 * moves in `MEMORY.md` is still there when they open it again. Until now the
 * document was read newest first.
 *
 * - `"position"` counts up the page: the highest is on top. It starts as the
 *   second the fact was kept at, so one that a bot learns, or that another bot
 *   of the same person shares, stands where its date puts it with nothing to
 *   renumber, and a line put between two others takes a number between theirs.
 *   Only `numeric` always has one: a `double precision` runs out after some
 *   twenty lines added under the same one.
 * - The default is what the release before this one leaves on the rows it
 *   writes while both run.
 * - No index: a bot keeps at most `BOT_MEMORY_FACTS_MAX` facts, which
 *   `IDX_bot_memory_fact_bot` finds and the read sorts.
 * - The backfill is one statement over a table of a few hundred rows on the
 *   deployment that has any. Facts of one instant are set a nanosecond apart,
 *   in the order they were read in, or no line could go between them.
 */
export class AddMemoryFactPosition1798727065319 implements MigrationInterface {
  name = 'AddMemoryFactPosition1798727065319';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "bot_memory_fact"
        ADD COLUMN "position" numeric NOT NULL DEFAULT EXTRACT(epoch FROM now())
    `);
    await queryRunner.query(`
      UPDATE "bot_memory_fact" fact
         SET "position" = EXTRACT(epoch FROM fact."createdAt") + ranked."nth" * 0.000000001
        FROM (
          SELECT "id", row_number() OVER (PARTITION BY "botId" ORDER BY "createdAt", "id") AS "nth"
            FROM "bot_memory_fact"
        ) ranked
       WHERE ranked."id" = fact."id"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_memory_fact" DROP COLUMN "position"`);
  }
}
