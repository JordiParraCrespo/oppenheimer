import type { MigrationInterface, QueryRunner } from 'typeorm';

const BOT_PROVIDERS = `'anthropic', 'glm', 'openai', 'chatgpt', 'xai'`;
const WITH_GEMINI = `${BOT_PROVIDERS}, 'gemini'`;
const OTHER_CREDENTIALS = `'groq', 'elevenlabs', 'google_places'`;

/** Each provider check that lists the bot providers: its table, constraint, column and the ids after them. */
const CHECKS = [
  [
    'model_provider_credential',
    'CHK_model_provider_credential_provider',
    '"provider"',
    OTHER_CREDENTIALS,
  ],
  ['bot', 'CHK_bot_provider', '"provider"', ''],
  ['utility_model_settings', 'CHK_utility_model_settings_provider', '"provider"', `'off'`],
  ['bot_turn', 'CHK_bot_turn_provider', '"provider"', ''],
  ['bot_model_call', 'CHK_bot_model_call_provider', 'provider', ''],
  ['voice_settings', 'CHK_voice_settings_polish_provider', '"polishProvider"', `'off'`],
] as const;

function check(providers: string, rest: string): string {
  return rest ? `${providers}, ${rest}` : providers;
}

/**
 * Gemini, on a workspace's own Gemini API key, as a sixth bot provider: every
 * check that lists the bot providers takes `gemini` (a stored key, a bot, a
 * turn and its model calls, and the utility and voice-polish choices). No
 * column changes; `gemini` fits the 16-character `provider` columns.
 *
 * `down()` removes what runs on Gemini (its keys, bots, turns and model
 * calls; a utility or polish choice of it goes back to automatic) and
 * restores the five-provider checks.
 */
export class AddGeminiProvider1796304733260 implements MigrationInterface {
  name = 'AddGeminiProvider1796304733260';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, name, column, rest] of CHECKS) {
      await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "${name}"`);
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" CHECK (${column} IN (${check(WITH_GEMINI, rest)}))`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "model_provider_credential" WHERE "provider" = 'gemini'`);
    await queryRunner.query(`DELETE FROM "bot_model_call" WHERE provider = 'gemini'`);
    await queryRunner.query(`DELETE FROM "bot_turn" WHERE "provider" = 'gemini'`);
    await queryRunner.query(`DELETE FROM "bot" WHERE "provider" = 'gemini'`);
    await queryRunner.query(
      `UPDATE "utility_model_settings" SET "provider" = NULL, "model" = NULL WHERE "provider" = 'gemini'`,
    );
    await queryRunner.query(
      `UPDATE "voice_settings" SET "polishProvider" = NULL, "polishModel" = NULL WHERE "polishProvider" = 'gemini'`,
    );
    for (const [table, name, column, rest] of CHECKS) {
      await queryRunner.query(`ALTER TABLE "${table}" DROP CONSTRAINT "${name}"`);
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" CHECK (${column} IN (${check(BOT_PROVIDERS, rest)}))`,
      );
    }
  }
}
