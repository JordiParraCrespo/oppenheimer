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
 * that overlap cannot both move it. No mail is kept: an id, a state word and
 * a message id per item.
 */
export class AddMailWatchState1795941207540 implements MigrationInterface {
  name = 'AddMailWatchState1795941207540';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "mail_watch_state" (
        "triggerId" uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "historyId" character varying(32),
        "items" jsonb NOT NULL DEFAULT '[]',
        "version" integer NOT NULL DEFAULT 1,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_mail_watch_state" PRIMARY KEY ("triggerId"),
        CONSTRAINT "CHK_mail_watch_state_version" CHECK ("version" >= 1),
        CONSTRAINT "FK_mail_watch_state_trigger" FOREIGN KEY ("triggerId")
          REFERENCES "automation_trigger" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_mail_watch_state_organization" FOREIGN KEY ("organizationId")
          REFERENCES "organization" ("id") ON DELETE CASCADE
      )`);
    // Backs the organization foreign key, so a workspace's delete finds its rows.
    await queryRunner.query(
      `CREATE INDEX "IDX_mail_watch_state_organization" ON "mail_watch_state" ("organizationId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "mail_watch_state"`);
  }
}
