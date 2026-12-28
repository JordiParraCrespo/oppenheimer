import { useRef, useState } from 'react';

/**
 * The activity feed that opens in the panel's place: which is up, and the
 * panel's row that opened the feed, which takes the focus back on `close`.
 * `dismiss` drops the feed without that, as when the panel goes with it.
 */
export function useActivityFeed() {
  const [feedOpen, setFeedOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  return {
    feedOpen,
    open: () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setFeedOpen(true);
    },
    close: () => {
      setFeedOpen(false);
      const back = opener.current;
      requestAnimationFrame(() => back?.focus());
    },
    dismiss: () => setFeedOpen(false),
  };
}
