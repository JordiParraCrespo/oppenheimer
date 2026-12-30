/** The one state a bot's row shows, first match wins; null shows none. */
export type BotRowState = 'needsInput' | 'working' | 'unread' | null;

export function botRowState(bot: {
  waiting: boolean;
  working: boolean;
  unread: boolean;
}): BotRowState {
  if (bot.waiting) return 'needsInput';
  if (bot.working) return 'working';
  if (bot.unread) return 'unread';
  return null;
}
