import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A milestone runs over days: it gets a start beside `targetDate`, which is
 * its end.
 *
 * - `date NULL`: a milestone can have no dates, only an end, or both, so an
 *   existing one keeps its target as its end and has no start.
 * - `CHK_milestone_dates`: the start is on or before the end when both are
 *   set. Every existing row passes it, since none has a start.
 * - No index: the milestones are read per workspace, in memory, as before.
 */
export class AddMilestoneStartDate1796291338535 implements MigrationInterface {
  name = 'AddMilestoneStartDate1796291338535';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "milestone" ADD COLUMN IF NOT EXISTS "startDate" date`);
    await queryRunner.query(
      `ALTER TABLE "milestone" ADD CONSTRAINT "CHK_milestone_dates" CHECK ("startDate" IS NULL OR "targetDate" IS NULL OR "startDate" <= "targetDate")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "milestone" DROP CONSTRAINT IF EXISTS "CHK_milestone_dates"`,
    );
    await queryRunner.query(`ALTER TABLE "milestone" DROP COLUMN IF EXISTS "startDate"`);
  }
}
