import type { SessionChat } from '@oppenheimer/frontend-consumer';
import { type RefObject, useState } from 'react';
import { flushSync } from 'react-dom';
import { keptTurn } from '../../lib/reader-place';
import {
  firstDrawn,
  followingFrom,
  type HeldTurn,
  heldTurn,
  TURNS_SHOWN,
} from '../lib/drawn-window';
import { useEarlierOnReach } from './use-earlier-on-reach';

/**
 * Grows the chat above what the reader is on without moving it: the update
 * is drawn at once, so the turns it adds can be measured, and the column
 * keeps its distance from the end.
 */
function keepingPlace(box: HTMLElement | null, grow: () => void): void {
  const fromEnd = box ? box.scrollHeight - box.scrollTop : 0;
  flushSync(grow);
  if (box) box.scrollTop = box.scrollHeight - fromEnd;
}

/**
 * Which of the chat's turns are drawn, and reading up into the earlier ones.
 * At the latest the window follows the end; away from it, its first turn is
 * held, so a turn arriving never takes one off the top of what the reader is
 * on. Back at the latest, it follows again.
 *
 * `earlier` is the ref of the spinner at the top: coming near it draws the
 * turns the chat holds above, or, past them, asks the host for a page
 * (`SessionChat.loadOlder`), so neither is waited for at the top. `drawFrom`
 * widens the window to a turn above it.
 */
export function useDrawnTurns({
  chat,
  ids,
  atLatest,
  scroller,
}: {
  chat: SessionChat;
  /** Every turn the chat holds, in order. */
  ids: readonly string[];
  atLatest: boolean;
  scroller: RefObject<HTMLElement | null>;
}) {
  // A reader back where they left the chat has the window from their turn.
  const [held, setHeld] = useState<HeldTurn | null>(() => {
    const at = ids.indexOf(keptTurn(chat) ?? '');
    return at >= 0 ? heldTurn(ids, at) : null;
  });
  const [wasAtLatest, setWasAtLatest] = useState(atLatest);
  if (wasAtLatest !== atLatest) {
    setWasAtLatest(atLatest);
    setHeld(atLatest ? null : (held ?? heldTurn(ids, followingFrom(ids))));
  }
  const first = firstDrawn(ids, held);

  const earlier = useEarlierOnReach(() => {
    if (first > 0) {
      keepingPlace(scroller.current, () =>
        setHeld(heldTurn(ids, Math.max(0, first - TURNS_SHOWN))),
      );
    } else {
      chat.loadOlder();
    }
  }, scroller);

  function drawFrom(turnId: string) {
    const at = ids.indexOf(turnId);
    if (at >= 0 && at < first) setHeld(heldTurn(ids, at));
  }

  return { first, shown: first > 0 ? ids.slice(first) : ids, earlier, drawFrom };
}
