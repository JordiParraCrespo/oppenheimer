import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A bot's send that is on its way to the host. The day's sends were counted in
 * `telegram_message`, which a send reaches only once it has gone, so sends made at
 * the same moment were each counted without the others and passed the limit
 * together. A send now claims its place first, under an advisory lock per
 * account, and what is claimed counts beside what was sent.
 *
 * `telegram_send_claim`: one row per send under way. The transaction that keeps the sent
 * message deletes its claim, and so does a send the host refused. A row left
 * behind is a send whose end nobody heard (no answer in time, a process that
 * stopped): it may have gone, so it counts until the day's window passes it,
 * and the account's next claim deletes it. That bounds the table at the day's
 * limit per account, so it needs no retention job. Rows are never updated, so
 * there is no `updatedAt`.
 *
 * Not a state on `telegram_message`: a message is stored under the id the
 * host answers with, which a send under way does not have, and every read of a
 * chat would have to leave the unsent ones out.
 *
 *   Q1 an account's claims in the window  → IDX_telegram_send_claim_account
 *   Q2 an account's claims past it        → IDX_telegram_send_claim_account
 *   Q3 a claim released, by its id        → PK_telegram_send_claim
 *
 * The index also serves the cascade from `telegram_account`.
 */
export class CountTelegramSendsUnderWay1798455065225 implements MigrationInterface {
  name = 'CountTelegramSendsUnderWay1798455065225';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE telegram_send_claim (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "accountId" uuid NOT NULL,
        "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
        CONSTRAINT "PK_telegram_send_claim" PRIMARY KEY (id),
        CONSTRAINT "FK_telegram_send_claim_account" FOREIGN KEY ("organizationId", "accountId")
          REFERENCES telegram_account ("organizationId", id) ON DELETE CASCADE
      )
    `);
    // Q1, Q2
    await queryRunner.query(
      `CREATE INDEX "IDX_telegram_send_claim_account" ON telegram_send_claim ("organizationId", "accountId", "createdAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE telegram_send_claim`);
  }
}
