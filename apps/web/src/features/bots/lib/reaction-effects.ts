/** The effect a bot's reaction plays when it lands while its chat is open (`.reaction-fx-*` in the design system's stylesheet). */
export type ReactionEffect = 'thumbs' | 'heart' | 'confetti' | 'laugh' | 'pop';

const EFFECTS: Readonly<Record<string, ReactionEffect>> = {
  '👍': 'thumbs',
  '❤': 'heart',
  '🎉': 'confetti',
  '😂': 'laugh',
};

/** The effect for an emoji, with or without its presentation selector; any emoji without one of its own pops. */
export function reactionEffect(emoji: string): ReactionEffect {
  return EFFECTS[emoji.replaceAll('️', '')] ?? 'pop';
}
