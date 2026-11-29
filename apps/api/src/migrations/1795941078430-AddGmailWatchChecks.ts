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
 * primary key; the poll's upsert, on the primary key. No organization column:
 * the row is read only through its connection, which carries the tenant.
 */
export class AddGmailWatchChecks1795941078430 implements MigrationInterface {
  name = 'AddGmailWatchChecks1795941078430';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE gmail_watch_check (
        "connectionId" uuid NOT NULL,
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
        CONSTRAINT "FK_gmail_watch_check_connection" FOREIGN KEY ("connectionId")
          REFERENCES gmail_connection(id) ON DELETE CASCADE
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE gmail_watch_check');
  }
}
