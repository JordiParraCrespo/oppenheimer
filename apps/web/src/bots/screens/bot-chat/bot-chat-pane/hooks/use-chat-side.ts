import { useRef, useState } from 'react';

/** What stands beside the chat in the activity panel's place. */
export type ChatSideView = { kind: 'feed' } | { kind: 'session'; sessionId: string };

/**
 * What opens beside the chat in the activity panel's place, the activity feed
 * or one session, and what opened it, which takes the focus back on `close`.
 * A session opened from the feed goes back to the row that opened the feed,
 * since the feed's own rows are gone by then; one opened from the chat, to its
 * line there. `dismiss` drops the view
 * without that, as when the panel goes with it.
 */
export function useChatSide() {
  const [view, setView] = useState<ChatSideView | null>(null);
  /** What was pressed since the panel last stood in its own place, latest last. */
  const openers = useRef<HTMLElement[]>([]);

  const open = (next: ChatSideView) => {
    if (!view) openers.current = [];
    if (document.activeElement instanceof HTMLElement) openers.current.push(document.activeElement);
    setView(next);
  };

  return {
    view,
    openFeed: () => open({ kind: 'feed' }),
    openSession: (sessionId: string) => open({ kind: 'session', sessionId }),
    close: () => {
      setView(null);
      requestAnimationFrame(() =>
        openers.current
          .filter((opener) => opener.isConnected)
          .at(-1)
          ?.focus(),
      );
    },
    dismiss: () => setView(null),
  };
}
