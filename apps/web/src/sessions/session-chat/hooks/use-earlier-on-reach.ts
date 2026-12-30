import { useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import { type RefObject, useState } from 'react';

/**
 * How far above what the reader sees the earlier turns are drawn or asked
 * for: two of the pane's heights, so a page is there before a steady scroll
 * reaches it.
 */
const AHEAD = '200% 0px 0px 0px';

/**
 * Draws a chat's earlier turns before the reader gets to them: `showEarlier`
 * runs when the element given to the returned ref, at the top of what is
 * drawn, comes within `AHEAD` of the view of `scroller`.
 *
 * An element still that near after the turns were added is not seen again by
 * the observer, so the caller keys it by what is left above it, and the new
 * one is observed afresh.
 *
 * The element is held in state, not attached to in its ref: that render makes
 * the chat's scroll reach its end before the observer looks, so a chat that
 * opens is not taken for one scrolled to its top.
 */
export function useEarlierOnReach(
  showEarlier: () => void,
  scroller: RefObject<HTMLElement | null>,
): (element: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const latest = useLatest(showEarlier);
  useSubscription(element, () => {
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) latest.current();
      },
      { root: scroller.current, rootMargin: AHEAD },
    );
    observer.observe(element);
    return () => observer.disconnect();
  });
  return setElement;
}
