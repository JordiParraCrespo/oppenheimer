import {
  BOT_PROVIDER_CATALOG,
  BOT_PROVIDERS,
  type BotProvider,
} from '@oppenheimer/shared/schemas/bot';
import {
  UTILITY_MODEL_OFF,
  type UtilityModelChoice,
  type UtilityModelSettings,
  type UtilityModelSettingsDto,
} from '@oppenheimer/shared/schemas/utility-model';
import { AUTOMATIC } from './voice-settings';

/** One bot provider in the provider select, and whether the workspace holds its credential. */
export interface UtilityProviderOption {
  provider: BotProvider;
  available: boolean;
}

/**
 * What the Utility tab draws for the workspace's choice: the provider select's
 * value and choices (every bot provider, one without a credential marked so;
 * picking it is allowed, and the server's model answers until it is
 * connected), and the chosen provider's models with the one shown.
 */
export function utilityModelView(data: UtilityModelSettingsDto) {
  const provider = data.provider;
  const bot = provider !== null && provider !== UTILITY_MODEL_OFF ? provider : null;
  const models = bot ? BOT_PROVIDER_CATALOG[bot].models : [];
  return {
    provider: provider ?? AUTOMATIC,
    options: BOT_PROVIDERS.map(
      (id): UtilityProviderOption => ({ provider: id, available: data.available.includes(id) }),
    ),
    models,
    model: bot ? (data.model ?? models.find((row) => row.default)?.id ?? models[0]?.id) : null,
  };
}

/** The choice on another provider select value: its model back to that provider's default. */
export function withUtilityProvider(value: string): UtilityModelSettings {
  return { provider: value === AUTOMATIC ? null : (value as UtilityModelChoice), model: null };
}

/** The choice alone, without what the workspace can choose from: what `PUT` takes. */
export function utilityChoiceOf(data: UtilityModelSettingsDto): UtilityModelSettings {
  return { provider: data.provider, model: data.model };
}
