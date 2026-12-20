import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `bot_subscription.lookChainId`: the one chain of looks a followed session's
 * task is owed (#1342, "babysitting"; #1352). A second follow of the same
 * task (an answer, a watch) starts a new chain and names it here; a check
 * whose chain is not this one ends without a turn, so looks never multiply.
 * Null when no chain runs (it stopped, or none was ever staged), which is
 * when a session event finding the task running starts one again.
 *
 * - Nullable, no default and no backfill: a chain queued before this column
 *   carries no id and runs as it did until the first new one names itself.
 * - No index: it is read and written by the subscription's primary key.
 * - Not part of the aggregate's version: it is the look scheduler's own
 *   state, written by statements of its own, so a wake's versioned write
 *   never conflicts with a look.
 */
export class AddBotSubscriptionLookChain1797726020306 implements MigrationInterface {
  name = 'AddBotSubscriptionLookChain1797726020306';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_subscription" ADD "lookChainId" uuid`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bot_subscription" DROP COLUMN "lookChainId"`);
  }
}
