import { useElement } from '@oppenheimer/design-system-web';
import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useLocation, useMatches, useRouterState } from '@tanstack/react-router';
import { type RefCallback, useRef } from 'react';

/** How far each history entry was scrolled, by the router's key for the entry. */
const positions = new Map<string, number>();
/** Entries kept: enough for a long back-and-forth, without growing for ever. */
const KEPT = 200;

function remember(entry: string, top: number) {
  positions.delete(entry);
  positions.set(entry, top);
  if (positions.size > KEPT) positions.delete(positions.keys().next().value as string);
}

/**
 * A ref for a scroller that one frame keeps across pages, placed when the page
 * changes: the leaf route (a search param over the same page, `?task=` over
 * the board, keeps its place) or the measure it is drawn at (a pull request's
 * briefing and its description).
 *
 * A new page opens at the top. Going back (or forward) to a page opens it
 * where the person left it: each history entry remembers how far the scroller
 * was scrolled, including an entry a search param opened over the same page.
 *
 * It acts only once the router has settled. While a navigation is pending the
 * location is already the next entry but the page on screen is still the
 * last one, and the scroll events of a page being swapped (the browser
 * clamping a shorter one) belong to neither, so nothing is recorded then.
 *
 * A frame that mounts (back from a page that is the whole pane, such as an
 * artifact) places itself once on its first settled run: an entry it
 * remembers goes back to its place, anything else opens at the top.
 *
 * The scroller stays mounted across pages it frames. Remounting it to reset
 * the scroll would take the page's state, focus and transitions with it.
 */
export function useScrollReset<T extends HTMLElement>(measure: string): RefCallback<T> {
  const scroller = useRef<T | null>(null);
  const page = useMatches({ select: (matches) => matches.at(-1)?.routeId });
  const entry = useLocation({ select: (location) => location.state.__TSR_key ?? location.href });
  const settled = useRouterState({ select: (state) => state.status === 'idle' });
  /** The entry the scroller is placed for; `null` while a navigation is pending. */
  const placedFor = useRef<string | null>(null);
  /** What the scroller was last placed for; `null` until a frame that just mounted has been placed. */
  const shown = useRef<{ entry: string; page: typeof page; measure: string } | null>(null);

  const ref = useElement<T>((element) => {
    scroller.current = element;
    const onScroll = () => {
      if (placedFor.current) remember(placedFor.current, element.scrollTop);
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      scroller.current = null;
    };
  }, []);

  // An entry visited before goes back to its place, a new page to the top, and
  // a new entry over the same page (a search param) keeps the place it opens at.
  function place(element: T) {
    const last = shown.current;
    shown.current = { entry, page, measure };
    const saved = positions.get(entry);
    if (!last) {
      if (saved !== undefined) element.scrollTo({ top: saved });
      return;
    }
    if (last.entry === entry && last.page === page && last.measure === measure) return;
    if (saved !== undefined) element.scrollTo({ top: saved });
    else if (last.page === page && last.measure === measure) remember(entry, element.scrollTop);
    else element.scrollTo({ top: 0 });
  }

  // Not in the ref: a page's own effects may scroll as it opens, and this has the last word.
  useSubscription(settled ? [entry, page, measure].join('\n') : null, () => {
    if (!scroller.current) return;
    placedFor.current = entry;
    place(scroller.current);
    return () => {
      placedFor.current = null;
    };
  });
  return ref;
}
