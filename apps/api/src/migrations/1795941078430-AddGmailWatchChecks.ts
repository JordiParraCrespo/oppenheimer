import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mail: `gmail_watch_check`, how the minute's poll last went for one watched
 * Gmail account, so a routine's card can tell "nothing arrived"
 * from "we could not look".
 *
 * One row per connection, keyed by its id and gone with it: the poll that
 * already runs writes it once per account it reads, success or failure, and
 * nothing else does. It is aggregate health, never a log: no row per message,
 * no subject, sender or body. It lives beside `gmail_connection` rather than on
 * it because it is rewritten every minute while a routine watches, and the
 * connection row is what Settings and every bot turn read.
 *
 * - `checkedAt`: the last read of the mailbox that worked;
 * - `failedAt` and `failure`: the last read that did not, and why
 *   (`disconnected`, `rate_limited`, `unavailable`); a failure older than
 *   `checkedAt` is over;
 * - `historyResetAt`: the last time Gmail no longer kept the history the mark
 *   pointed at, so the read started again from now and mail from the gap woke
 *   nothing. A first read, or one after a pause, is not a reset.
 *
 * Access patterns: the caller's accounts with their check, a join on the
 * primary key; the poll's upsert, on the primary key. The row carries its
 * workspace and points at its connection on `("organizationId", "id")`, so it
 * can never name another workspace's account, and goes with it. That key's
 * unique on `gmail_connection` is new here; the foreign key is backed by
 * `IDX_gmail_watch_check_organization_connection`.
 */
export class AddGmailWatchChecks1795941078430 implements MigrationInterface {
  name = 'AddGmailWatchChecks1795941078430';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_gmail_connection_organization_id"
         ON gmail_connection USING btree ("organizationId", id)`,
    );
    await queryRunner.query(
      `CREATE TABLE gmail_watch_check (
        "connectionId" uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "checkedAt" timestamp with time zone,
        "failedAt" timestamp with time zone,
        failure character varying(16),
        "historyResetAt" timestamp with time zone,
        "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
        "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "PK_gmail_watch_check" PRIMARY KEY ("connectionId"),
        CONSTRAINT "CHK_gmail_watch_check_failure" CHECK (
          failure IS NULL OR failure IN ('disconnected', 'rate_limited', 'unavailable')
        ),
        CONSTRAINT "CHK_gmail_watch_check_failed" CHECK ((failure IS NULL) = ("failedAt" IS NULL)),
        CONSTRAINT "FK_gmail_watch_check_connection" FOREIGN KEY ("organizationId", "connectionId")
          REFERENCES gmail_connection("organizationId", id) ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_gmail_watch_check_organization_connection"
         ON gmail_watch_check USING btree ("organizationId", "connectionId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE gmail_watch_check');
    await queryRunner.query('DROP INDEX "UQ_gmail_connection_organization_id"');
  }
}
