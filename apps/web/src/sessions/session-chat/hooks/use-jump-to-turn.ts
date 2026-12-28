import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * The room left over a turn the chat jumps to: the chat's own at its top. It
 * shows the edge of the spinner over the first drawn turn, so landing there
 * brings the earlier ones, as scrolling to it does.
 */
const LANDING_PX = 24;

/**
 * Takes the reader to a turn, its start at the top of the chat. A turn above
 * the drawn window is drawn first (`draw`), at once, so it can be measured.
 * Whether the chat goes on following its end is `useStickToBottom`'s (`jump`).
 */
export function useJumpToTurn({
  scroller,
  draw,
  jump,
}: {
  scroller: RefObject<HTMLElement | null>;
  draw: (turnId: string) => void;
  jump: (top: number) => void;
}): (turnId: string) => void {
  return (turnId) => {
    flushSync(() => draw(turnId));
    const box = scroller.current;
    const turn = box?.querySelector(`[data-turn="${CSS.escape(turnId)}"]`);
    if (!box || !turn) return;
    const over = turn.getBoundingClientRect().top - box.getBoundingClientRect().top;
    jump(box.scrollTop + over - LANDING_PX);
  };
}
