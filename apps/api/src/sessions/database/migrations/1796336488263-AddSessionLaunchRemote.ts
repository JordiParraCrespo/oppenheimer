import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The vendor's remote project a session's agent runs its conversations in,
 * with the session's terminal as their client (Antigravity's Remote Agents,
 * `agy --remote-agent --project <name>`). Folded from `session.requested`'s
 * launch, so a restart opens the same remote project. It is the session's
 * project's name when the session was created and is never rewritten: a
 * project renamed later keeps its sessions on the remote project they began
 * in. Null for every session that runs its agent on the host, which is every
 * existing row. 200, the bound of a project's name. A nullable column with no
 * default rewrites no rows.
 */
export class AddSessionLaunchRemote1796336488263 implements MigrationInterface {
  name = 'AddSessionLaunchRemote1796336488263';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "work_session" ADD COLUMN "launchRemoteProject" varchar(200)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "work_session" DROP COLUMN "launchRemoteProject"`);
  }
}
