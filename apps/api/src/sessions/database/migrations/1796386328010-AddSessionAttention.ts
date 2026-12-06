import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A person's time on a session, measured in their console: one row per hour
 * of one drawing of the session's pane (a span, its id made by the browser),
 * with the seconds the tab was visible (`openSeconds`) and, of those, the
 * seconds they were at it (`attendedSeconds`). Each row is a **running
 * total** the console resends; the write keeps the greater of what is stored
 * and what arrived, so a retry or a last send racing a regular one never
 * counts twice.
 *
 * Tenant data, reached through `UQ_work_session_organization_id` so a row can
 * never name another workspace's session, and cascaded away with it. The
 * person's own: cascaded away with their account, and a span another person
 * or another session wrote is refused by the write. The session's project is
 * read through the session, not copied, so a session moved to another
 * project takes its time with it.
 *
 * It grows by an hour's rows per pane a person keeps open (a handful a day),
 * kept as long as the session: no retention of its own.
 *
 * Access patterns and the index that serves each:
 *   Q1 upsert one span's hours; is the span another's     → PK_session_attention ("spanId" leads)
 *   Q2 a workspace's time over a range of hours           → IDX_session_attention_hour
 *   Q3 a session's delete cascading to its rows           → IDX_session_attention_session
 *   Q4 an account's delete cascading to its rows          → IDX_session_attention_user
 */
export class AddSessionAttention1796386328010 implements MigrationInterface {
  name = 'AddSessionAttention1796386328010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "session_attention" (
        "spanId"          uuid NOT NULL,
        "hourStart"       TIMESTAMP WITH TIME ZONE NOT NULL,
        "organizationId"  uuid NOT NULL,
        "userId"          uuid NOT NULL,
        "sessionId"       uuid NOT NULL,
        "openSeconds"     integer NOT NULL DEFAULT 0,
        "attendedSeconds" integer NOT NULL DEFAULT 0,
        "createdAt"       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt"       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_session_attention" PRIMARY KEY ("spanId", "hourStart"),
        CONSTRAINT "FK_session_attention_session"
          FOREIGN KEY ("organizationId", "sessionId") REFERENCES "work_session"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_session_attention_user"
          FOREIGN KEY ("userId") REFERENCES "user"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "CHK_session_attention_seconds" CHECK (
          "openSeconds" BETWEEN 0 AND 3600 AND "attendedSeconds" BETWEEN 0 AND "openSeconds"
        ),
        CONSTRAINT "CHK_session_attention_hour" CHECK (date_trunc('hour', "hourStart") = "hourStart")
      )
    `);
    // Q2: the tenant, then the range.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_attention_hour" ON "session_attention" ("organizationId", "hourStart")`,
    );
    // Q3: the session's composite foreign key.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_attention_session" ON "session_attention" ("organizationId", "sessionId")`,
    );
    // Q4: the account's foreign key.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_attention_user" ON "session_attention" ("userId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_session_attention_user"`);
    await queryRunner.query(`DROP INDEX "IDX_session_attention_session"`);
    await queryRunner.query(`DROP INDEX "IDX_session_attention_hour"`);
    await queryRunner.query(`DROP TABLE "session_attention"`);
  }
}
