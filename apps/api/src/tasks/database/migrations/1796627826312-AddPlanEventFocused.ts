import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `plan_event` learns one kind, `focused`: a task's TODO day or its place on
 * To do moved. The row keeps only the latest, so without it no past day's list
 * can be rebuilt. The payload is the day before and after and the off-To do
 * flag before and after.
 *
 * - Only `CHK_plan_event_kind` changes: it is dropped and added again with the
 *   new kind. Every existing row passes it. Nothing is backfilled, since what a
 *   task was planned for before today is not known; the reader counts from the
 *   workspace's first `focused` row and says so.
 * - No index: the To do reads go through `IDX_plan_event_occurred`, as the
 *   other kinds do.
 */
export class AddPlanEventFocused1796627826312 implements MigrationInterface {
  name = 'AddPlanEventFocused1796627826312';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE plan_event DROP CONSTRAINT "CHK_plan_event_kind"`);
    await queryRunner.query(
      `ALTER TABLE plan_event ADD CONSTRAINT "CHK_plan_event_kind" CHECK (kind IN (${kinds([...BEFORE, 'focused'])}))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM plan_event WHERE kind = 'focused'`);
    await queryRunner.query(`ALTER TABLE plan_event DROP CONSTRAINT "CHK_plan_event_kind"`);
    await queryRunner.query(
      `ALTER TABLE plan_event ADD CONSTRAINT "CHK_plan_event_kind" CHECK (kind IN (${kinds(BEFORE)}))`,
    );
  }
}

/** The kinds `CHK_plan_event_kind` held before this ran. */
const BEFORE = [
  'created',
  'deleted',
  'completed',
  'reopened',
  'status_changed',
  'rescheduled',
  'reassigned',
  'blocked',
  'unblocked',
  'session_linked',
  'milestone_created',
  'milestone_deleted',
  'milestone_renamed',
  'milestone_retargeted',
  'milestone_moved',
];

function kinds(list: readonly string[]): string {
  return list.map((kind) => `'${kind}'`).join(', ');
}
