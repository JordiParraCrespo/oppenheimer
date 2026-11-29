import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Who acted on an inbound event, by the source's stable id as well as the
 * login it showed: GitHub's numeric user id, which a rename keeps. A
 * session's wake compares it with its owner's own GitHub ids, so an owner's
 * comment (most often their agent's, posted through `gh` with their token)
 * wakes none of their sessions. Nullable: mail names no such id, and the rows
 * stored before keep none, which any reader takes as "not known". No index:
 * nothing filters on it; it is read with the row.
 */
export class KeepInboundEventActorId1795955697731 implements MigrationInterface {
  name = 'KeepInboundEventActorId1795955697731';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inbound_event" ADD COLUMN IF NOT EXISTS "actorId" varchar(64)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "inbound_event" DROP COLUMN IF EXISTS "actorId"`);
  }
}
