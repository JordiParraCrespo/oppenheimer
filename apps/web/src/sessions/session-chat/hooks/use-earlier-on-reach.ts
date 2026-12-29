import { useLatest, useOnUnmount, useSubscription } from '@oppenheimer/frontend-core/react';
import { useRef, useState } from 'react';

/**
 * How long the spinner at the top of a chat shows before the earlier turns
 * it stands for are drawn. The chat holds them already, so it waits only
 * long enough that a scroll passing the top does not draw a page.
 */
const EARLIER_AFTER_MS = 200;

/**
 * Draws a chat's earlier turns once the reader scrolls up to the element
 * given to the returned ref: `showEarlier` runs `EARLIER_AFTER_MS` after it
 * comes into view, once however often it is seen meanwhile; at once when
 * `now`, for turns the reader already waited for (a page asked of the host).
 *
 * An element still in view after the turns were added is not seen again by the
 * observer, so the caller keys it by how many turns are left above it, and
 * the new one is observed afresh. A wait already running goes on across the
 * two, so the timer is the component's and not the element's.
 *
 * The element is held in state, not attached to in its ref: that render makes
 * the chat's scroll reach its end before the observer looks, so a chat that
 * opens is not taken for one scrolled to its top.
 */
export function useEarlierOnReach(
  showEarlier: () => void,
  now = false,
): (element: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useLatest({ showEarlier, now });
  const reached = () => {
    if (latest.current.now) {
      latest.current.showEarlier();
      return;
    }
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      latest.current.showEarlier();
    }, EARLIER_AFTER_MS);
  };
  useOnUnmount(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    // A chat hidden and shown again keeps this ref, and may be scrolled up again.
    timer.current = null;
  });
  useSubscription(element, () => {
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) reached();
    });
    observer.observe(element);
    return () => observer.disconnect();
  });
  return setElement;
}
