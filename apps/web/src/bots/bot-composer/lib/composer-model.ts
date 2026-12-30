import {
  BOT_PROVIDER_CATALOG,
  type BotProvider,
  botModelOf,
  botTakesImages,
} from '@oppenheimer/shared/schemas/bot';

/** What the composer says of the bot's model, and whether it reads images. */
export interface ComposerModel {
  providerLabel: string;
  label: string;
  takesImages: boolean;
}

/** `model` null is the provider's default. */
export function composerModelOf(provider: BotProvider, model: string | null): ComposerModel {
  const providerLabel = BOT_PROVIDER_CATALOG[provider].label;
  return {
    providerLabel,
    label: botModelOf(provider, model)?.label ?? providerLabel,
    takesImages: botTakesImages(provider),
  };
}
