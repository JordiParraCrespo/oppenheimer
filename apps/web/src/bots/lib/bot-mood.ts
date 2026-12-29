import type { MascotMood } from '@oppenheimer/design-system-web';

/**
 * What a bot's character acts out, the same wherever it is drawn: asking for
 * you first, then working, asleep while the host it runs on is `offline`,
 * else idle.
 */
export function botMood(bot: { waiting: boolean; working: boolean; offline: boolean }): MascotMood {
  if (bot.waiting) return 'needs';
  if (bot.working) return 'working';
  return bot.offline ? 'asleep' : 'idle';
}
