import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An owner's channel turn whose answer is held back because the person wrote
 * again before it went: `bot_turn."heldForTurnId"`, the turn their next
 * message opened, which says whether its own answer replaces the held one
 * and releases it otherwise.
 *
 * The hold is decided once, when the turn ends, under the lock on the bot
 * that queuing a message takes too, and stored here, so the turn's delivery,
 * the next turn's context and that turn's delivery all read one decision.
 * Working it out again from timestamps at each read was the first design:
 * a message whose row committed after the ended turn's delivery had looked,
 * or one stopped while it waited, made the readers disagree, and an answer
 * went twice or never.
 *
 * - Composite on `("organizationId", …)` like every other turn reference, so
 *   a hold never points into another workspace. Deleting the later turn (a
 *   cleared chat) only loses the link (`ON DELETE SET NULL (column)`); the
 *   earlier turn's answer is then simply not sent, as nothing would ask for
 *   it.
 * - Unique among the rows that have one: a turn is the next message of at
 *   most one earlier turn.
 *
 * Access patterns and the index that serves each:
 * - the turn whose answer was held for this one (the next turn's context and
 *   delivery), and the FK's referencing side: `UQ_bot_turn_held_for`, partial;
 * - whether a turn's own answer is held: the column on the row its delivery
 *   already reads.
 */
export class HoldBotTurnReplyForNextMessage1795942802099 implements MigrationInterface {
  name = 'HoldBotTurnReplyForNextMessage1795942802099';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot_turn ADD COLUMN "heldForTurnId" uuid`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_bot_turn_held_for" ON bot_turn USING btree ("organizationId", "heldForTurnId") WHERE ("heldForTurnId" IS NOT NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE bot_turn ADD CONSTRAINT "FK_bot_turn_held_for" FOREIGN KEY ("organizationId", "heldForTurnId") REFERENCES bot_turn("organizationId", id) ON DELETE SET NULL ("heldForTurnId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE bot_turn DROP CONSTRAINT "FK_bot_turn_held_for"`);
    await queryRunner.query(`DROP INDEX "UQ_bot_turn_held_for"`);
    await queryRunner.query(`ALTER TABLE bot_turn DROP COLUMN "heldForTurnId"`);
  }
}
