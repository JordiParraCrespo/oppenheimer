/**
 * The effects a bot can play over its chat (`play_effect`): a moment of
 * celebration or drama drawn by the console over the whole screen, once, as
 * the call lands. The console owns how each one looks; the model names one.
 */
export const CHAT_EFFECTS = [
  'confetti',
  'fireworks',
  'bombs',
  'balloons',
  'hearts',
  'snow',
  'stars',
  'rain',
  'rocket',
  'money',
  'trophy',
  'matrix',
  'love',
] as const;

export type ChatEffect = (typeof CHAT_EFFECTS)[number];

/** Whether `value` is an effect the console knows how to play. */
export function isChatEffect(value: unknown): value is ChatEffect {
  return typeof value === 'string' && (CHAT_EFFECTS as readonly string[]).includes(value);
}
