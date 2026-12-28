import { useGlobalEvent } from '@oppenheimer/design-system-web';
import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { useAcknowledgeBot, useBotWaitingOnYou } from '@oppenheimer/frontend-consumer/react';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRef } from 'react';

/**
 * The open chat is read, as an open session's report is: while it is drawn
 * and the tab is in front, a bot with a message the person has not read (the
 * sidebar's blue dot) or that waits on them (a failed turn's amber dot) is
 * acknowledged, at once or when the reader comes back to the tab, on every
 * device. One try per bot and last message; coming back to the tab tries a
 * failed read again, so an API that is down is not asked in a loop.
 */
export function useReadBotOnOpen(bot: Pick<BotEntity, 'id' | 'unread' | 'lastActivityAt'>): void {
  const { mutate } = useAcknowledgeBot();
  const waiting = useBotWaitingOnYou(bot.id);
  const tried = useRef<string | null>(null);
  const { id } = bot;
  const key =
    bot.unread || waiting ? `${id}:${bot.lastActivityAt.getTime()}:${String(waiting)}` : null;

  const read = () => {
    if (document.visibilityState !== 'visible') tried.current = null;
    else if (tried.current !== key) {
      tried.current = key;
      mutate(id);
    }
  };
  useOncePer(key, read);
  useGlobalEvent('document', 'visibilitychange', key ? read : null);
}
