import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A child session's own worktree is cut from the commit its parent's HEAD was
 * at when it asked (`session.spawn`'s `startCommit`), not from its base's tip.
 * It is kept on the checkout so a `session.create` sent again (a lost answer,
 * a restart before the worktree existed) cuts from the same commit.
 *
 * A full git object id, SHA-1 or SHA-256, lowercase hex, as the protocol takes
 * it; null for every checkout cut from its base. Nothing reads by it, so no
 * index.
 */
export class AddCheckoutStartCommit1797510278282 implements MigrationInterface {
  name = 'AddCheckoutStartCommit1797510278282';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "session_checkout"
        ADD COLUMN "startCommit" varchar,
        ADD CONSTRAINT "CHK_session_checkout_start_commit"
          CHECK ("startCommit" IS NULL OR "startCommit" ~ '^[0-9a-f]{40}([0-9a-f]{24})?$')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "session_checkout"
        DROP CONSTRAINT "CHK_session_checkout_start_commit",
        DROP COLUMN "startCommit"
    `);
  }
}
