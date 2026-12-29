import { useRef, useState } from 'react';

/** What stands beside the chat in the activity panel's place. */
export type ChatSideView = { kind: 'feed' } | { kind: 'session'; sessionId: string };

/**
 * What opens beside the chat in the activity panel's place, the activity feed
 * or one session, and what opened it, which takes the focus back on `close`.
 * A session opened from the feed goes back to the row that opened the feed,
 * since the feed's own rows are gone by then. `dismiss` drops the view
 * without that, as when the panel goes with it.
 */
export function useChatSide() {
  const [view, setView] = useState<ChatSideView | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const open = (next: ChatSideView) => {
    if (view?.kind !== 'feed') {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setView(next);
  };

  return {
    view,
    openFeed: () => open({ kind: 'feed' }),
    openSession: (sessionId: string) => open({ kind: 'session', sessionId }),
    close: () => {
      setView(null);
      const back = opener.current;
      requestAnimationFrame(() => back?.focus());
    },
    dismiss: () => setView(null),
  };
}
