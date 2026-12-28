import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Whether GitHub held more repositories than a token's check keeps, so a
 * missing one reads as past the limit and not as one the token cannot open.
 *
 * Read with the row; no index. The constant default is added without a
 * rewrite, then one backfill of the tokens holding the thousand a check keeps:
 * GitHub may have ended exactly there, which the next check settles.
 */
export class AddGithubTokenStoppedShort1798466686359 implements MigrationInterface {
  name = 'AddGithubTokenStoppedShort1798466686359';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE github_token ADD COLUMN "stoppedShort" BOOLEAN NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `UPDATE github_token SET "stoppedShort" = true WHERE jsonb_array_length("repositories") >= 1000`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE github_token DROP COLUMN "stoppedShort"`);
  }
}
