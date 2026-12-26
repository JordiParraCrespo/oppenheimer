import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The latest title a session took from its conversation is read after every
 * answer its agent finishes (`findConversationNameMark`), and again under the
 * session's row lock when a new title is stored. Titles come at each doubling
 * of the conversation, so a log of tens of thousands of entries holds a dozen,
 * or none, and `IDX_work_session_event_session_seq` alone reads the whole log
 * to find that out.
 *
 * Partial on the kind: an append of any other entry never touches this index,
 * and the log is written far more than it is read. `seq` last, so the read
 * walks backwards with no `Sort`. The `payload ->> 'source'` condition stays a
 * filter: a session has too few titles to index it.
 *
 * Access pattern:
 *   a session's newest title from its conversation → IDX_work_session_event_named
 *
 * Additive: dropping the index brings back the slower read and nothing else.
 */
export class IndexSessionNames1797959405715 implements MigrationInterface {
  name = 'IndexSessionNames1797959405715';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_work_session_event_named" ON "work_session_event" ("sessionId", "seq") WHERE "kind" = 'session.named'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_work_session_event_named"`);
  }
}
