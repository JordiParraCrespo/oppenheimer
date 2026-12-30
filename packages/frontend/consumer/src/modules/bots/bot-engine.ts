import type { SessionEffort } from '@oppenheimer/shared/agents';
import {
  type BotProvider,
  botModelOf,
  botTurnEffort,
  preferredKeyedProvider,
} from '@oppenheimer/shared/schemas/bot';

/**
 * Where a bot whose provider has no key moves: the first provider, in
 * `BOT_PROVIDER_PREFERENCE`, that has one. Undefined when its own has a key, or when
 * none does and there is nowhere to go.
 */
export function keyedProviderFor(
  configured: readonly BotProvider[],
  current: BotProvider,
): BotProvider | undefined {
  if (configured.includes(current)) return undefined;
  return preferredKeyedProvider(configured);
}

/** The model the button names: the bot's, or its provider's default when it has none. */
export function botModel(provider: BotProvider, model: string | null): string | null {
  return botModelOf(provider, model)?.id ?? null;
}

/**
 * What the effort slider draws for a bot's model: its levels and the bot's
 * level when the model offers it; on Auto the level its turns run at, the
 * bot floor on a model whose own default is below it (`botTurnEffort`), the
 * model's default otherwise. `null` when the model takes no effort, and the
 * slider is not drawn.
 */
export function botEffort(
  provider: BotProvider,
  model: string | null,
  /** Null is Auto. */
  effort: SessionEffort | null,
): { levels: readonly SessionEffort[]; value: SessionEffort } | null {
  const offered = botModelOf(provider, model)?.effort;
  if (!offered) return null;
  return {
    levels: offered.levels,
    value:
      effort !== null && offered.levels.includes(effort)
        ? effort
        : (botTurnEffort(provider, model, null) ?? offered.default),
  };
}
