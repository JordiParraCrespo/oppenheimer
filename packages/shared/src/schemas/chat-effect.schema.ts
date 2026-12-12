/**
 * The effects a bot can play over its chat (`play_effect`): a moment of
 * celebration or drama drawn by the console over the whole screen, once, as
 * the call lands. The console owns how each one looks; the model names one.
 * In the order a person who asks for all of them sees them (`play_effects`).
 */
export const CHAT_EFFECTS = [
  'confetti',
  'fireworks',
  'balloons',
  'stars',
  'trophy',
  'rocket',
  'money',
  'hearts',
  'love',
  'snow',
  'rain',
  'matrix',
  'jedi',
  'ironman',
  'ninja',
  'dragon',
  'wizard',
  'chef',
  'bombs',
] as const;

export type ChatEffect = (typeof CHAT_EFFECTS)[number];

/**
 * The most effects one `play_effects` call plays, one after another: each
 * effect once, so a sequence is bounded by the list itself.
 */
export const CHAT_EFFECT_SEQUENCE_MAX = CHAT_EFFECTS.length;

/** Whether `value` is an effect the console knows how to play. */
export function isChatEffect(value: unknown): value is ChatEffect {
  return typeof value === 'string' && (CHAT_EFFECTS as readonly string[]).includes(value);
}

/**
 * The effects a `play_effects` call plays, in the order it names them: those
 * the console knows, each once, at most `CHAT_EFFECT_SEQUENCE_MAX`. The tool's
 * answer and the console's player both read a sequence through this, so what
 * the model is told played is what the person sees.
 */
export function chatEffectSequence(values: readonly unknown[]): ChatEffect[] {
  return [...new Set(values.filter(isChatEffect))].slice(0, CHAT_EFFECT_SEQUENCE_MAX);
}
