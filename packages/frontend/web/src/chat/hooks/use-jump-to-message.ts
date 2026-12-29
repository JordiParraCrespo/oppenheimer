import type { RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * The room left over a message the chat jumps to: the chat's own at its top.
 * In a session's chat it shows the edge of the spinner over the first drawn
 * turn, so landing there brings the earlier ones, as scrolling to it does.
 */
const LANDING_PX = 24;

/**
 * Takes the reader to a message, its start at the top of the chat. One the
 * chat holds but has not drawn is drawn first (`draw`), at once, so it can be
 * measured. Whether the chat goes on following its end is
 * `useStickToBottom`'s (`jump`).
 */
export function useJumpToMessage({
  scroller,
  mark,
  draw,
  jump,
}: {
  scroller: RefObject<HTMLElement | null>;
  /** The attribute that holds a drawn message's id. */
  mark: string;
  draw?: (id: string) => void;
  jump: (top: number) => void;
}): (id: string) => void {
  return (id) => {
    if (draw) flushSync(() => draw(id));
    const box = scroller.current;
    const message = box?.querySelector(`[${mark}="${CSS.escape(id)}"]`);
    if (!box || !message) return;
    const over = message.getBoundingClientRect().top - box.getBoundingClientRect().top;
    jump(box.scrollTop + over - LANDING_PX);
  };
}
