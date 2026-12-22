import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An MCP client refreshes its access token about hourly, and each refresh finds
 * the row by its refresh token twice: the gate's own read
 * (`oauth-grant-gate.util.ts`), then Better Auth's. Neither can be cached, the
 * second is not ours to rewrite, and every refresh adds a row that nothing
 * removes, so both scanned a table that only grows.
 *
 * Not unique: Better Auth promises nothing about it, and a constraint would be
 * new behavior. Pruning expired rows is a retention decision, left out.
 *
 * Access pattern:
 *   the grant a refresh token names → IDX_oauthAccessToken_refreshToken
 *
 * Additive: dropping the index brings back the scan and nothing else.
 */
export class IndexOAuthRefreshToken1797959406868 implements MigrationInterface {
  name = 'IndexOAuthRefreshToken1797959406868';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_oauthAccessToken_refreshToken" ON "oauthAccessToken" ("refreshToken")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_oauthAccessToken_refreshToken"`);
  }
}
