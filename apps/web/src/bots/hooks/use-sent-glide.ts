import { isSendingBotTurn } from '@oppenheimer/frontend-consumer';
import { useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import { createContext, type RefObject, useContext, useMemo, useRef, useState } from 'react';

/**
 * The chat's scrolling pane, for what inside it moves the scroll: the pane,
 * the room after the transcript, and `hold`, which tells following the
 * latest that something else owns the scroll until it lets go. The value
 * never changes, so nothing re-renders through it.
 */
export const ChatScroll = createContext<{
  scroller: RefObject<HTMLDivElement | null>;
  room: RefObject<HTMLDivElement | null>;
  hold: (owning: boolean) => void;
} | null>(null);

/** How long a message you just sent takes to glide up to the top of the pane. */
const SLIDE_MS = 320;

/**
 * Where the gliding message sits, from the pane's top, this far into its
 * slide: a cubic ease-out, quick to leave and soft to land, that lands
 * exactly on `to` at `SLIDE_MS` (Synara's `anchorSlideOffsetPx`).
 */
function slideOffset(from: number, to: number, elapsed: number): number {
  if (elapsed >= SLIDE_MS) return to;
  const progress = Math.max(0, elapsed) / SLIDE_MS;
  return from + (to - from) * (1 - (1 - progress) ** 3);
}

function padding(box: HTMLElement): { top: number; bottom: number } {
  const style = getComputedStyle(box);
  return {
    top: Number.parseFloat(style.paddingTop) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
  };
}

/**
 * The send the pane glides for: the newest message starts one, except the
 * stored message that takes the place of the one drawn on send, which keeps
 * that one's.
 */
function glideOf(
  named: { id: string | undefined; glide: string | undefined },
  sentId: string | undefined,
): string | undefined {
  if (sentId === named.id) return named.glide;
  const stored =
    named.id !== undefined && isSendingBotTurn(named.id) && sentId && !isSendingBotTurn(sentId);
  return stored ? named.glide : sentId;
}

/**
 * The way Synara's transcript scrolls after a send: the message you sent
 * glides up to the top of the pane and the answer grows beneath it. `sentId`
 * is the newest message you sent; the one the chat opens with is where it
 * already is, and each new one glides.
 *
 * The pane's `room`, after the transcript, holds the space below that lets
 * the message sit at the top: sized so the bottom of the chat is where it
 * rests, one top padding down, and shrinking as the answer fills it, so once
 * the answer outgrows the pane following the latest carries on as before.
 * The room stays after the turn ends (taking it away would yank the settled
 * chat), but once nothing is `answering`, a scroll gives back what of it is
 * out of sight, so scrolling down again ends at the last line and not in a gap.
 * While the bot answers it stays whole: giving it back would leave a reader who
 * scrolled up at the pane's end, and the growing answer would pull them down.
 *
 * The glide owns the scroll while it runs (`hold`), and lets go the moment
 * the scroll is not where it left it: the reader took hold.
 */
export function useSentGlide(sentId: string | undefined, answering: boolean): void {
  const pane = useContext(ChatScroll);
  // One glide per send: the stored message taking the place of the one drawn
  // on send keeps its glide, running or done, and only moves the anchor.
  const [named, setNamed] = useState({ id: sentId, glide: sentId });
  const glide = glideOf(named, sentId);
  if (sentId !== named.id) setNamed({ id: sentId, glide });
  const opened = useRef(glide);
  const anchor = useRef<HTMLElement | null>(null);
  const gliding = useRef(false);
  // How much of this send's room the reader has scrolled past and given back.
  const given = useRef(0);
  const newest = useLatest(sentId);
  const busy = useLatest(answering);
  // The gliding message as it is drawn now: another element once its stored
  // message takes the place of the one drawn on send.
  const anchorIn = (box: HTMLElement) => {
    const id = newest.current;
    if (anchor.current && id !== undefined && anchor.current.dataset.messageId !== id) {
      anchor.current = sentElement(box, id);
    }
    return anchor.current;
  };

  const giveBack = (box: HTMLElement, room: HTMLElement) => {
    const height = Number.parseFloat(room.style.height) || 0;
    const past = Math.min(height, box.scrollHeight - box.clientHeight - box.scrollTop);
    if (past <= 0) return;
    given.current += past;
    room.style.height = `${height - past}px`;
    // All of it gone: a pane that grows later must not open it again.
    if (past === height) anchor.current = null;
  };

  // Sizes the room to the pane and the transcript as they change, and gives it
  // back as the reader scrolls.
  useSubscription(pane, () => {
    const box = pane?.scroller.current;
    const room = pane?.room.current;
    const transcript = room?.previousElementSibling;
    if (!box || !room || !transcript || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => reserve(box, room, anchorIn(box), given.current));
    observer.observe(box);
    observer.observe(transcript);
    const onScroll = () => {
      if (!busy.current && !gliding.current) giveBack(box, room);
    };
    // Captured, so the pane's own listener reads the end as this leaves it.
    box.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', onScroll, { capture: true });
    };
  });

  // Glides each new send to the top, a frame loop over the pane's scroll. Before
  // paint, so it holds the scroll before the pane follows the growth. A new
  // pane value stops the glide under way, as a new send does.
  const send = useMemo(() => (glide === undefined ? null : { pane, glide }), [pane, glide]);
  const slide = () => {
    const box = pane?.scroller.current;
    const room = pane?.room.current;
    if (!pane || !box || !room || glide === undefined || glide === opened.current) return;
    opened.current = glide;
    const element = sentElement(box, glide);
    anchor.current = element;
    given.current = 0;
    reserve(box, room, element, 0);
    const instant = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!element || instant || typeof requestAnimationFrame === 'undefined') {
      scrollTo(box, box.scrollHeight);
      return;
    }

    const rest = padding(box).top;
    const offset = () =>
      (anchorIn(box) ?? element).getBoundingClientRect().top - box.getBoundingClientRect().top;
    const from = Math.min(Math.max(offset(), rest), box.clientHeight);
    const start = performance.now();
    let left = box.scrollTop;
    let frame: number | undefined;
    const own = (owning: boolean) => {
      gliding.current = owning;
      pane.hold(owning);
    };
    own(true);
    const step = () => {
      frame = undefined;
      if (Math.abs(box.scrollTop - left) > 1) {
        own(false);
        return;
      }
      const elapsed = performance.now() - start;
      if (elapsed >= SLIDE_MS) {
        own(false);
        scrollTo(box, box.scrollHeight);
        return;
      }
      const max = box.scrollHeight - box.clientHeight;
      const target = box.scrollTop + offset() - slideOffset(from, rest, elapsed);
      scrollTo(box, Math.min(max, Math.max(0, target)));
      left = box.scrollTop;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      own(false);
    };
  };
  useSubscription(send, slide, { beforePaint: true });
}

/** The element that draws the message, by its id. */
function sentElement(box: HTMLElement, id: string): HTMLElement | null {
  return box.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);
}

/** Moves the pane; a plain function, as the pane is the context's and not this hook's. */
function scrollTo(box: HTMLElement, top: number): void {
  box.scrollTop = top;
}

/**
 * Room below `anchor` so that the bottom of the chat is where it sits at the
 * top, less what the reader has `given` back.
 */
function reserve(
  box: HTMLElement,
  room: HTMLElement,
  anchor: HTMLElement | null,
  given: number,
): void {
  let height = 0;
  if (anchor?.isConnected) {
    const pad = padding(box);
    const below = room.getBoundingClientRect().top - anchor.getBoundingClientRect().top;
    height = Math.max(0, box.clientHeight - pad.top - pad.bottom - below - given);
  }
  room.style.height = `${height}px`;
}
