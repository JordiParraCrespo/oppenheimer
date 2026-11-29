import { z } from 'zod';
import { BOT_PROVIDER_CATALOG, BOT_PROVIDERS, type BotProvider } from './bot.schema.js';

/**
 * The short calls the product makes on a workspace's behalf, outside any bot:
 * a session's title from its first prompts, and a pull request's brief on the
 * review deck. They run on the model the workspace picks here.
 */

/** Nothing is sent anywhere: titles come from the prompt's own words, a card shows the description. */
export const UTILITY_MODEL_OFF = 'off' as const;
export const UTILITY_MODEL_CHOICES = [...BOT_PROVIDERS, UTILITY_MODEL_OFF] as const;
export type UtilityModelChoice = (typeof UTILITY_MODEL_CHOICES)[number];

/**
 * `PUT /v1/utility-model`: the workspace's choice, replaced whole. A
 * null provider is automatic, the server's own model (`LLM_*`) when it has
 * one; a bot provider is that provider's credential, at `model` or the
 * provider's default; `off` sends nothing. A chosen provider the workspace
 * holds no credential for falls back to automatic until it is connected; one
 * whose credential is there but fails sends nothing rather than go elsewhere.
 */
export const utilityModelSettingsSchema = z
  .object({
    provider: z.enum(UTILITY_MODEL_CHOICES).nullable(),
    model: z.string().min(1).max(64).nullable(),
  })
  .superRefine((value, context) => {
    if (value.model === null) return;
    const provider = value.provider;
    const listed =
      provider !== null &&
      provider !== UTILITY_MODEL_OFF &&
      BOT_PROVIDER_CATALOG[provider].models.some((row) => row.id === value.model);
    if (!listed) {
      context.addIssue({
        code: 'custom',
        path: ['model'],
        params: { i18nKey: 'validation.invalid' },
      });
    }
  });
export type UtilityModelSettings = z.infer<typeof utilityModelSettingsSchema>;

/** A workspace that never chose: automatic, as before there was a choice. */
export const DEFAULT_UTILITY_MODEL_SETTINGS: UtilityModelSettings = Object.freeze({
  provider: null,
  model: null,
});

/**
 * `GET /v1/utility-model`: the choice, the bot providers the workspace
 * holds a credential for (in `BOT_PROVIDERS` order), and whether the server
 * has a model of its own, which is what automatic runs on.
 */
export interface UtilityModelSettingsDto extends UtilityModelSettings {
  available: BotProvider[];
  server: boolean;
}
