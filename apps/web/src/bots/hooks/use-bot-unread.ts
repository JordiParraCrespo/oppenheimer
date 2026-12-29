import { useOncePer } from '@oppenheimer/frontend-core/react';
import { setStoredMark, useStoredMark } from '@oppenheimer/frontend-web';

/**
 * The bots the reader marked unread to come back to later, kept on this
 * device as a session's marks are: their ids. A mark is the reader's, not the
 * bot's, so the API never hears of it; opening the bot's chat takes it off.
 */
const BOT_UNREAD_KEY = 'oppenheimer.bots.unread';

const setBotUnread = (id: string, unread: boolean) => setStoredMark(BOT_UNREAD_KEY, id, unread);

/** One row's unread mark, and the mark; re-renders when it changes, whoever wrote it. */
export function useBotUnread(id: string) {
  const unread = useStoredMark(BOT_UNREAD_KEY, id);
  return { unread, setUnread: (next: boolean) => setBotUnread(id, next) };
}

/**
 * Opening a bot's chat takes its unread mark off, wherever it is open (its
 * page, a section, beside a session). Keyed on the bot alone: one marked while
 * its chat is open keeps the mark until the reader comes back to it.
 */
export function useClearBotUnreadOnOpen(botId: string): void {
  useOncePer(botId, () => setBotUnread(botId, false));
}
