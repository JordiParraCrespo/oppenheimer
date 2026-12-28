import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * The room left over a turn the chat jumps to: the chat's own at its top. It
 * shows the edge of the spinner over the first drawn turn, so landing there
 * brings the earlier ones, as scrolling to it does.
 */
const LANDING_PX = 24;
/** Landing this close to the end is landing on it, as `useStickToBottom` counts it. */
const END_PX = 80;

/**
 * Takes the reader to a turn, its start at the top of the chat. A turn above
 * the drawn window is drawn first (`draw`), at once, so it can be measured.
 * The chat stops following its end (`leave`), unless the turn is so near it
 * that the end is where the reader lands (`toLatest`), which it then follows.
 */
export function useJumpToTurn({
  scroller,
  draw,
  leave,
  toLatest,
}: {
  scroller: RefObject<HTMLElement | null>;
  draw: (turnId: string) => void;
  leave: () => void;
  toLatest: () => void;
}): (turnId: string) => void {
  return (turnId) => {
    flushSync(() => draw(turnId));
    const box = scroller.current;
    const turn = box?.querySelector(`[data-turn="${CSS.escape(turnId)}"]`);
    if (!box || !turn) return;
    const over = turn.getBoundingClientRect().top - box.getBoundingClientRect().top;
    const top = box.scrollTop + over - LANDING_PX;
    if (top > box.scrollHeight - box.clientHeight - END_PX) {
      toLatest();
      return;
    }
    leave();
    box.scrollTop = top;
  };
}
