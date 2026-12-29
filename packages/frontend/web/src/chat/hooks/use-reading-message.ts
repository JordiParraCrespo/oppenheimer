import { useSubscription } from '@oppenheimer/frontend-core/react';
import { type RefObject, useState } from 'react';

/** How far under the chat's top a message may start and still be the one being read: past where a jump lands. */
const READING_PX = 64;

/** The last drawn message that starts at the top of the view or above it. */
function messageAtTop(box: HTMLElement, mark: string): string | null {
  const line = box.getBoundingClientRect().top + READING_PX;
  const drawn = [...box.querySelectorAll(`[${mark}]`)];
  const above = drawn.filter((message) => message.getBoundingClientRect().top <= line);
  return (above.at(-1) ?? drawn[0])?.getAttribute(mark) ?? null;
}

/**
 * The message the reader has at the top of the chat, as they scroll and as
 * the pane changes size, which can move the lines with no scroll; at the
 * latest it is `last`, however many short ones are on screen with it.
 */
export function useReadingMessage({
  scroller,
  mark,
  atLatest,
  last,
}: {
  scroller: RefObject<HTMLElement | null>;
  /** The attribute that holds a drawn message's id. */
  mark: string;
  atLatest: boolean;
  last: string | null;
}): string | null {
  const [top, setTop] = useState<string | null>(null);
  useSubscription(scroller, () => {
    const box = scroller.current;
    if (!box) return;
    const read = () => setTop(messageAtTop(box, mark));
    box.addEventListener('scroll', read, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    observer?.observe(box);
    return () => {
      box.removeEventListener('scroll', read);
      observer?.disconnect();
    };
  });
  return atLatest ? last : top;
}
