import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A person's mute on a session: while the row exists, that session is never
 * unattended for them and raises none of their notifications. It lived in
 * one browser's localStorage before, so other browsers, devices, the
 * extension and the CLI did not know it.
 *
 * One row per (person, session): the primary key is the pair, and a mute is
 * a fact with no other state, so unmuting deletes the row (no soft delete;
 * `createdAt` is when it was muted). It is tenant data, so it carries
 * `organizationId` and reaches its session through
 * `UQ_work_session_organization_id`: a mute can never name another
 * workspace's session.
 *
 * ON DELETE CASCADE on both sides: a mute means nothing without its person or
 * its session (and the session's cascade covers the organization's).
 *
 * Access patterns and the index that serves each:
 *   Q1 which of these sessions the caller muted (userId, sessionId IN …) → PK_session_mute
 *   Q2 mute or unmute one (userId, sessionId)                           → PK_session_mute
 *   Q3 a session's delete cascading to its mutes                         → IDX_session_mute_session
 *   Q4 a person's delete cascading to their mutes                        → PK_session_mute (userId leads)
 *
 * Bounded by sessions times people in a personal workspace: no retention.
 */
export class AddSessionMutes1796338235182 implements MigrationInterface {
  name = 'AddSessionMutes1796338235182';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "session_mute" (
        "userId"         uuid NOT NULL,
        "sessionId"      uuid NOT NULL,
        "organizationId" uuid NOT NULL,
        "createdAt"      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_session_mute" PRIMARY KEY ("userId", "sessionId"),
        CONSTRAINT "FK_session_mute_user"
          FOREIGN KEY ("userId") REFERENCES "user"("id")
          ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_session_mute_session"
          FOREIGN KEY ("organizationId", "sessionId") REFERENCES "work_session"("organizationId", "id")
          ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    // Q3: the session's foreign key, tenant first.
    await queryRunner.query(
      `CREATE INDEX "IDX_session_mute_session" ON "session_mute" ("organizationId", "sessionId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_session_mute_session"`);
    await queryRunner.query(`DROP TABLE "session_mute"`);
  }
}
