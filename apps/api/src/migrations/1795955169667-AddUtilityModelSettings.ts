import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The model a workspace's short product calls run on (Settings → Model
 * providers, Utility): a session's title from its prompts, a pull request's
 * brief on the review deck.
 *
 * One row per workspace, keyed by its organization, read on each title and
 * each brief and written whole from Settings, so the primary key is its only
 * index. Both columns are nullable: a null provider is automatic (the
 * server's own model), a null model is the provider's default, and a
 * workspace that never chose has no row. The provider is checked against the
 * ids the API knows; the model id is the provider's own, checked against the
 * catalog by the API (a model a provider retires must not fail a migration).
 * The row goes with its workspace.
 */
export class AddUtilityModelSettings1795955169667 implements MigrationInterface {
  name = 'AddUtilityModelSettings1795955169667';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "utility_model_settings" (
        "organizationId" uuid NOT NULL,
        "provider" varchar(16),
        "model" varchar(64),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_utility_model_settings" PRIMARY KEY ("organizationId"),
        CONSTRAINT "FK_utility_model_settings_organization" FOREIGN KEY ("organizationId")
          REFERENCES "organization"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_utility_model_settings_provider" CHECK ("provider" IN ('anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'off'))
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "utility_model_settings"`);
  }
}
