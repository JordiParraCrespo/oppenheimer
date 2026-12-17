import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A session another session's agent started (`session.spawn`) names it:
 * `parentSessionId`, and how the host keeps it, `childOptions`
 * (`{ outliveParent, quiet, keep }`), resent with every launch of the child.
 *
 * The parent is reached through `UQ_work_session_organization_id`, so a child
 * can never name another workspace's session. A row is only hard-deleted with
 * its workspace; should one go, its children stay and lose only the link
 * (`ON DELETE SET NULL ("parentSessionId")`, Postgres 15+), never the
 * workspace column the key shares.
 *
 * Access patterns and the index that serves each:
 *   Q1 a session's children (its live ones, for the cap)  → IDX_work_session_parent
 *   Q2 a session's parent, walked up for the depth cap    → PK_work_session
 *
 * Partial, since almost every session has no parent; the workspace rides
 * along so the index also backs the composite foreign key.
 */
export class AddWorkSessionParent1797504648412 implements MigrationInterface {
  name = 'AddWorkSessionParent1797504648412';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_session"
        ADD COLUMN "parentSessionId" uuid,
        ADD COLUMN "childOptions" jsonb,
        ADD CONSTRAINT "FK_work_session_parent"
          FOREIGN KEY ("organizationId", "parentSessionId")
          REFERENCES "work_session"("organizationId", "id")
          ON DELETE SET NULL ("parentSessionId") ON UPDATE NO ACTION,
        ADD CONSTRAINT "CHK_work_session_parent_options"
          CHECK ("parentSessionId" IS NULL OR "childOptions" IS NOT NULL)
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_work_session_parent" ON "work_session" ("parentSessionId", "organizationId")
        WHERE "parentSessionId" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_work_session_parent"`);
    await queryRunner.query(`
      ALTER TABLE "work_session"
        DROP CONSTRAINT IF EXISTS "CHK_work_session_parent_options",
        DROP CONSTRAINT IF EXISTS "FK_work_session_parent",
        DROP COLUMN IF EXISTS "childOptions",
        DROP COLUMN IF EXISTS "parentSessionId"
    `);
  }
}
