/** Effects one turn may play: a celebration, not a light show. */
export const EFFECTS_PER_TURN = 2;

/**
 * `play_effects` calls one turn may make: one sequence, when the person asks
 * for several effects or all of them. Bounded by `CHAT_EFFECT_SEQUENCE_MAX`.
 */
export const EFFECT_SEQUENCES_PER_TURN = 1;

/**
 * The effects a sequence plays: in the order asked, each once, at most
 * `max`. A repeat is dropped so a sequence never outgrows the list.
 */
export function effectSequence<T extends string>(effects: readonly T[], max: number): T[] {
  return [...new Set(effects)].slice(0, max);
}
