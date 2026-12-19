import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The console stops reading every task of the workspace: each screen asks
 * `GET /v1/tasks` for what it draws, a page at a time in board order
 * (`UQ_task_rank`), and two of those reads need an index to start from.
 *
 * - To do's day (`todoDay`) is an OR of branches that each start from a date:
 *   due on the day or before it (`IDX_task_due`, already there), or put on the
 *   day or before it. `IDX_task_focus ("organizationId", "focusDate")`, partial
 *   on a TODO date being set, is the second half, so the planner can OR two
 *   index scans instead of reading the organization's every task. Most tasks
 *   never get a TODO date, hence the partial index.
 * - The Inbox's agent tasks (`awaitingTriage`) are the untriaged ones not done.
 *   `CHK_task_triage` makes every untriaged task an agent's, and they are few
 *   at any time against the board, so `IDX_task_awaiting_triage` holds only
 *   them, in board order (`"organizationId", status, rank`), and a page stops at
 *   its `LIMIT` with no sort.
 *
 * While nothing is deployed the indexes are built in the boot transaction
 * (`database-design.md`, "Migrations").
 */
export class AddTaskTodoAndTriageIndexes1797721433475 implements MigrationInterface {
  name = 'AddTaskTodoAndTriageIndexes1797721433475';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_task_focus" ON task USING btree ("organizationId", "focusDate") WHERE "focusDate" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_task_awaiting_triage" ON task USING btree ("organizationId", status, rank) WHERE "triagedAt" IS NULL AND status <> 'done'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_task_awaiting_triage"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_task_focus"`);
  }
}
