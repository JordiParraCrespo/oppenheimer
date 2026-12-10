/** The themed reaction the console draws as an energy sword (a Jedi's); every channel still gets the emoji. */
const ENERGY_SWORD = '⚔️';

/** Whether a bot's reaction is drawn as the energy sword rather than its emoji, with or without its presentation selector. */
export function drawsEnergySword(emoji: string): boolean {
  return emoji.replaceAll('️', '') === ENERGY_SWORD.replaceAll('️', '');
}
