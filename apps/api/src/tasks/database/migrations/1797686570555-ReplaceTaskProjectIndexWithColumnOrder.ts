import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plan's board reads each column a page at a time (`GET /v1/plan/columns/:status`),
 * in board order, often narrowed to a project.
 *
 * - The whole board, a column at a time, is `"organizationId" = $1 AND status = $2
 *   ORDER BY rank`, which `UQ_task_rank ("organizationId", status, rank)` already
 *   serves: no `Sort`, and a page stops at its `LIMIT`.
 * - Narrowed to a project, the same read filtered on top of `UQ_task_rank` walks
 *   every other project's cards in that column to fill a page. So
 *   `IDX_task_project ("organizationId", "projectId")` becomes
 *   `IDX_task_project_column ("organizationId", "projectId", status, rank)`: the
 *   column of one project in board order. Its leading columns are the old
 *   index's, so it still backs the project foreign key and serves every read of
 *   a project's tasks the old one did (Plan's summary, a project's page); keeping
 *   both would cost every write a second index for nothing.
 * - Narrowed to a milestone, `IDX_task_milestone` finds the milestone's cards and
 *   they are sorted: a milestone holds few, so no index of its own.
 * - `rank` keeps its `COLLATE "C"` in the index, from the column.
 *
 * While nothing is deployed the index is built in the boot transaction
 * (`database-design.md`, "Migrations").
 */
export class ReplaceTaskProjectIndexWithColumnOrder1797686570555 implements MigrationInterface {
  name = 'ReplaceTaskProjectIndexWithColumnOrder1797686570555';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_task_project_column" ON task USING btree ("organizationId", "projectId", status, rank)`,
    );
    await queryRunner.query(`DROP INDEX "IDX_task_project"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_task_project" ON task USING btree ("organizationId", "projectId")`,
    );
    await queryRunner.query(`DROP INDEX "IDX_task_project_column"`);
  }
}
