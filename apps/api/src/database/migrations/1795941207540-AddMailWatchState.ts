import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stateful mail watches: a Gmail trigger with a `track` follows items
 * by an id and a state, and this is what each such trigger has told. It is
 * apart from the hub's `inbound_event`, which dedupes mail by account and
 * message: that says a mail was read, this says what was last told of an
 * item, so a reminder repeating a state stays quiet and a catch-up after a
 * gap tells a missed change once.
 *
 * One row per trigger, keyed by its id (one row per parent), and cascaded
 * with it: a ledger means nothing once its trigger is gone, and a trigger
 * written anew starts as a first watch. The items are a bounded list
 * (`TRACKED_ITEMS_MAX`) read and written whole, so `jsonb`; no query
 * filters on them. The one access pattern is the poll's lookup by trigger
 * ids, served by the primary key. `version` guards the write, so two polls
 * that overlap cannot both move it. `pending` is the delivery a change owes
 * the hub, written with the change and cleared once handed over, so a change
 * is never in the ledger without its wake; null when nothing is owed. No mail is kept: an id, a state word and
 * a message id per item.
 *
 * The trigger is referenced with its workspace, on a new unique
 * `("organizationId", "id")` of `automation_trigger`, so a ledger can never
 * point into another workspace; that key also cascades the workspace's
 * delete, so there is no foreign key to `organization` of its own. The index
 * on the same pair backs it.
 */
export class AddMailWatchState1795941207540 implements MigrationInterface {
  name = 'AddMailWatchState1795941207540';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // A SHARE lock, so the poll and the routines keep reading while it builds.
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_automation_trigger_organization_id"
         ON "automation_trigger" ("organizationId", "id")`,
    );
    await queryRunner.query(`
      CREATE TABLE "mail_watch_state" (
        "triggerId" uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "historyId" character varying(32),
        "items" jsonb NOT NULL DEFAULT '[]',
        "pending" jsonb,
        "version" integer NOT NULL DEFAULT 1,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mail_watch_state" PRIMARY KEY ("triggerId"),
        CONSTRAINT "CHK_mail_watch_state_version" CHECK ("version" >= 1),
        CONSTRAINT "FK_mail_watch_state_trigger" FOREIGN KEY ("organizationId", "triggerId")
          REFERENCES "automation_trigger" ("organizationId", "id") ON DELETE CASCADE
      )`);
    // Backs the foreign key, so a trigger's or a workspace's delete finds its row.
    await queryRunner.query(
      `CREATE INDEX "IDX_mail_watch_state_trigger" ON "mail_watch_state" ("organizationId", "triggerId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "mail_watch_state"`);
    await queryRunner.query(`DROP INDEX "UQ_automation_trigger_organization_id"`);
  }
}
