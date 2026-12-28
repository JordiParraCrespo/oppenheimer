import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A stop the host has not carried out, folded onto the session row.
 *
 * Stopping records `session.stopped` and sends the host one `session.stop`. A
 * host that was away, or whose link dropped as the stop was sent, never heard
 * of it: the console said "Stopped" while the agent worked on. A hello and a
 * heartbeat now send an owed stop again, so both need to know one is owed
 * without walking the log.
 *
 * `stopOwedSince` (`timestamptz`, null when nothing is owed) is the time of the
 * API's latest stop with no confirmation, report from the host or restart
 * request after it.
 *
 * No backfill: a session stopped before this may have been started again on
 * its host since, which no log says, and a stop sent now would end that work.
 *
 * No index: its readers filter by host and state first, through
 * `IDX_work_session_host_state`, and a fold that moves it stays a HOT update.
 */
export class FoldOwedSessionStop1798453000000 implements MigrationInterface {
  name = 'FoldOwedSessionStop1798453000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "work_session" ADD COLUMN "stopOwedSince" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "work_session" DROP COLUMN "stopOwedSince"`);
  }
}
