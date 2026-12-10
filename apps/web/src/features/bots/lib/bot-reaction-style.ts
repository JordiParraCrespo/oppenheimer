import type { BotReactionStyle } from '@oppenheimer/shared/schemas/bot';

/** The emoji a Jedi bot's reactions draw as an energy sword in the console; every channel still gets the emoji. */
const ENERGY_SWORD = '⚔️';

/** Whether a reaction of a bot with `style` is drawn as the energy sword rather than its emoji. */
export function drawsEnergySword(
  style: BotReactionStyle | null | undefined,
  emoji: string,
): boolean {
  return style === 'jedi' && emoji === ENERGY_SWORD;
}
