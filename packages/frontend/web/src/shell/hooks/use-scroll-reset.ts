import { useLocation, useMatches } from '@tanstack/react-router';
import { type RefObject, useEffect, useRef } from 'react';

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
 * A ref for a scroller that one frame keeps across pages, and the effect that
 * places it when the page changes: the leaf route (a search param over the
 * same page, `?task=` over the board, keeps its place) or the measure it is
 * drawn at (a pull request's briefing and its description).
 *
 * A new page opens at the top. Going back (or forward) to a page opens it
 * where the person left it: each history entry remembers how far the scroller
 * was scrolled, including an entry a search param opened over the same page.
 * The position is read while rendering, before the old page's content leaves
 * and the browser clamps the scroller.
 *
 * The scroller stays mounted. Remounting it to reset the scroll would take
 * the page's state, focus and transitions with it.
 */
export function useScrollReset<T extends HTMLElement>(measure: string): RefObject<T | null> {
  const scroller = useRef<T>(null);
  const page = useMatches({ select: (matches) => matches.at(-1)?.routeId });
  const entry = useLocation({ select: (location) => location.state.__TSR_key ?? location.href });
  const saved = positions.get(entry);
  const shown = useRef({ page, measure });

  // Subscribes to the scroller, to keep the entry's position as the person scrolls.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const onScroll = () => remember(entry, element.scrollTop);
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, [entry]);

  // Synchronises the DOM's scroll position with the history entry shown: an
  // entry visited before goes back to its place, a new page to the top, and a
  // new entry over the same page (a search param) keeps the place it opens at.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the saved position is read for the entry shown; a scroll that moves it is not a reason to place the scroller again.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const samePage = shown.current.page === page && shown.current.measure === measure;
    shown.current = { page, measure };
    if (saved !== undefined) element.scrollTo({ top: saved });
    else if (samePage) remember(entry, element.scrollTop);
    else element.scrollTo({ top: 0 });
  }, [entry, page, measure]);
  return scroller;
}
