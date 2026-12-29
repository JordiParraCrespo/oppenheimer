import {
  BOT_MEMORY_SCOPES,
  BOT_MEMORY_TIERS,
  type BotMemoryScope,
  type BotMemoryTier,
} from '@oppenheimer/shared';

/** How a stored fact is read into a turn; one this version does not know is in the profile. */
export function memoryTierOf(stored: string): BotMemoryTier {
  return BOT_MEMORY_TIERS.find((tier) => tier === stored) ?? 'profile';
}

/** Who a stored fact is about; one this version does not know stays with its bot. */
export function memoryScopeOf(stored: string): BotMemoryScope {
  return BOT_MEMORY_SCOPES.find((scope) => scope === stored) ?? 'bot';
}
