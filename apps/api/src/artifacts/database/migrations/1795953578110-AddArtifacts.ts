import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Artifacts: pages a bot built and kept in its workspace (an HTML or
 * Markdown report), read in the console's Artifacts.
 *
 * Access patterns:
 * - the workspace's artifacts, last changed first, at most 200 and without
 *   their content (`GET /v1/artifacts`): `IDX_artifact_org_updated`, read
 *   backwards, `id` the tiebreaker;
 * - one artifact of the workspace with its content (`GET /v1/artifacts/:id`,
 *   a bot revising one, a delete): the primary key, filtered on the tenant;
 * - counting the workspace's artifacts under the publish's advisory lock, so
 *   two publishes never both see room for one: the same index;
 * - a bot's delete setting its artifacts' `botId` to null: `IDX_artifact_bot`,
 *   which leads with the foreign key's columns;
 * - a shared link's lookup, by anyone with the address (`POST
 *   /v1/shared-artifacts/lookup`): `UQ_artifact_share_slug`, partial on the
 *   shared rows. The slug is 16 random bytes in base64url, kept as it is so
 *   the owner can copy the link again; stopping a share clears it, and the
 *   next share mints a new one.
 *
 * The bot is referenced on `("organizationId", "botId")`, so an artifact
 * cannot point at another workspace's bot. Deleting the bot keeps the page
 * and forgets who wrote it (`SET NULL ("botId")`, Postgres 15+); then no bot
 * may revise it. The workspace's delete cascades them away. Bounded at 200
 * rows per workspace, each at most 500 000 characters: no retention plan.
 * No version column: only the bot that published it revises it, and a
 * revision replaces the whole page, so the last one is the page.
 */
export class AddArtifacts1795953578110 implements MigrationInterface {
  name = 'AddArtifacts1795953578110';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE artifact (
        id uuid DEFAULT gen_random_uuid() NOT NULL,
        "organizationId" uuid NOT NULL,
        "botId" uuid,
        title character varying(120) NOT NULL,
        format character varying(16) NOT NULL,
        content text NOT NULL,
        "shareSlug" character varying(22),
        "sharedAt" timestamp with time zone,
        "shareApprovalIds" uuid[] DEFAULT '{}' NOT NULL,
        "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
        "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "PK_artifact" PRIMARY KEY (id),
        CONSTRAINT "CHK_artifact_format" CHECK (format IN ('html', 'markdown')),
        CONSTRAINT "CHK_artifact_title" CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
        CONSTRAINT "CHK_artifact_content" CHECK (char_length(content) BETWEEN 1 AND 500000),
        CONSTRAINT "CHK_artifact_share" CHECK (("shareSlug" IS NULL) = ("sharedAt" IS NULL))
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_artifact_org_updated" ON artifact ("organizationId", "updatedAt", id)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_artifact_bot" ON artifact ("organizationId", "botId") WHERE "botId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_artifact_share_slug" ON artifact ("shareSlug") WHERE "shareSlug" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE artifact ADD CONSTRAINT "FK_artifact_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE artifact ADD CONSTRAINT "FK_artifact_bot" FOREIGN KEY ("organizationId", "botId") REFERENCES bot("organizationId", id) ON DELETE SET NULL ("botId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE artifact`);
  }
}
