import { useSubscription } from '@oppenheimer/frontend-core/react';
import { type RefObject, useState } from 'react';

/** How far under the chat's top a turn may start and still be the one being read: past where a jump lands. */
const READING_PX = 64;

/** The last drawn turn that starts at the top of the view or above it. */
function turnAtTop(box: HTMLElement): string | null {
  const line = box.getBoundingClientRect().top + READING_PX;
  const turns = [...box.querySelectorAll<HTMLElement>('[data-turn]')];
  const above = turns.filter((turn) => turn.getBoundingClientRect().top <= line);
  return (above.at(-1) ?? turns[0])?.dataset.turn ?? null;
}

/**
 * The turn the reader has at the top of the chat, as they scroll; at the
 * latest it is `last`, however many short turns are on screen with it.
 */
export function useReadingTurn({
  scroller,
  atLatest,
  last,
}: {
  scroller: RefObject<HTMLElement | null>;
  atLatest: boolean;
  last: string | null;
}): string | null {
  const [top, setTop] = useState<string | null>(null);
  useSubscription(scroller, () => {
    const box = scroller.current;
    if (!box) return;
    const read = () => setTop(turnAtTop(box));
    box.addEventListener('scroll', read, { passive: true });
    return () => box.removeEventListener('scroll', read);
  });
  return atLatest ? last : top;
}
