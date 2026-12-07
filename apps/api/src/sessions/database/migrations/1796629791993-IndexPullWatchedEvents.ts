import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Analytics' GitHub tab counts the pull requests sessions followed over a
 * range (the agent funnel), from the log's `pull.watched` entries rather than
 * the fold (`work_session.watchedPulls`), which a close clears.
 *
 * - `IDX_work_session_event_pull_watched`: btree on `"occurredAt"`, partial on
 *   that one kind. A watch is a handful of rows per session against the
 *   thousands of other entries its log holds, so the index is small and the
 *   range read costs those rows, not every log line of every session in the
 *   workspace.
 *
 * Access pattern and the index that serves it:
 *   Q1 the `pull.watched` entries in a range, joined to their sessions for
 *      the workspace → IDX_work_session_event_pull_watched, then
 *      `work_session`'s primary key
 *
 * `work_session_event` has no `"organizationId"` (its header says why), so the
 * workspace cannot lead the index; the join narrows to it, and the kind keeps
 * the rows joined few.
 *
 * Plain `CREATE INDEX`, not `CONCURRENTLY`, as `AddSessionSearch` did:
 * migrations run at boot in one transaction, and no deployment holds sessions
 * anyone needs yet.
 */
export class IndexPullWatchedEvents1796629791993 implements MigrationInterface {
  name = 'IndexPullWatchedEvents1796629791993';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_work_session_event_pull_watched" ON "work_session_event"
        ("occurredAt") WHERE "kind" = 'pull.watched'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_work_session_event_pull_watched"`);
  }
}
