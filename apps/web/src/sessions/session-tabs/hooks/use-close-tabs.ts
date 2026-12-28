import { useNavigate } from '@tanstack/react-router';
import { type CloseTabs, openTabOf, tabAfterClosingMany, tabsToClose } from '../../lib/open-tabs';

/**
 * Closing tabs, one or the ones a menu names, and where that leaves the
 * reader: when the page on screen (`shownKey`, null on New session) closes
 * with them, the tab the close was asked on if it stays, else its neighbour,
 * else New session.
 */
export function useCloseTabs({
  order,
  shownKey,
  closeTabs,
  closeNewTab,
}: {
  /** The tabs as drawn. */
  order: readonly string[];
  shownKey: string | null;
  closeTabs: (keys: readonly string[]) => void;
  closeNewTab: () => void;
}) {
  const navigate = useNavigate();

  function goTo(key: string | null) {
    const tab = key ? openTabOf(key) : null;
    if (!tab) void navigate({ to: '/sessions/new' });
    else if (tab.kind === 'session') {
      void navigate({ to: '/sessions/$sessionId', params: { sessionId: tab.id } });
    } else void navigate({ to: '/sessions/bots/$botId', params: { botId: tab.id } });
  }

  function close(key: string, which: CloseTabs = 'this') {
    const closed = tabsToClose(order, key, which);
    const next = tabAfterClosingMany(order, shownKey, key, closed);
    closeTabs(closed);
    if (next !== shownKey) goTo(next);
  }

  // Closing New session on screen goes to the tab before it, the strip's last.
  function closeNew() {
    closeNewTab();
    const last = order.at(-1);
    if (shownKey === null && last) goTo(last);
  }

  return { close, closeNew };
}
