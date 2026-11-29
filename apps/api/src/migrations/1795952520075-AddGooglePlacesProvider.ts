import type { MigrationInterface, QueryRunner } from 'typeorm';

const OLD_PROVIDERS = `'anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'groq', 'elevenlabs'`;
const NEW_PROVIDERS = `${OLD_PROVIDERS}, 'google_places'`;

/**
 * A workspace's Google Places key (Settings → Model providers), for bots'
 * `places_search` and `place_details`: `model_provider_credential` takes
 * `google_places`, a key sealed like the others in the 16-character
 * `provider` column. It runs no bot, so `bot` and `bot_turn` keep their
 * checks, and no column is added.
 *
 * `down()` removes the stored Places keys and restores the seven-provider
 * check.
 */
export class AddGooglePlacesProvider1795952520075 implements MigrationInterface {
  name = 'AddGooglePlacesProvider1795952520075';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "model_provider_credential" DROP CONSTRAINT "CHK_model_provider_credential_provider"`,
    );
    await queryRunner.query(
      `ALTER TABLE "model_provider_credential" ADD CONSTRAINT "CHK_model_provider_credential_provider" CHECK ("provider" IN (${NEW_PROVIDERS}))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "model_provider_credential" WHERE "provider" = 'google_places'`,
    );
    await queryRunner.query(
      `ALTER TABLE "model_provider_credential" DROP CONSTRAINT "CHK_model_provider_credential_provider"`,
    );
    await queryRunner.query(
      `ALTER TABLE "model_provider_credential" ADD CONSTRAINT "CHK_model_provider_credential_provider" CHECK ("provider" IN (${OLD_PROVIDERS}))`,
    );
  }
}
