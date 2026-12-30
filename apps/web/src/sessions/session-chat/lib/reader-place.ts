import type { SessionChat } from '@oppenheimer/frontend-consumer';

/** Where a reader up in a chat was: a turn, and how far below the pane's top its own top was. */
interface ReaderPlace {
  turnId: string;
  offset: number;
}

/** Kept as long as the chat is (the module's `lib/session-chats.ts`); none for a reader at the latest. */
const places = new WeakMap<SessionChat, ReaderPlace>();

/** The turn the reader left the chat on, if they were up in it. */
export function keptTurn(chat: SessionChat): string | null {
  return places.get(chat)?.turnId ?? null;
}

/** Notes the first turn in view of `box`, or, for a reader at the latest, that there is no place to keep. */
export function keepPlace(chat: SessionChat, box: HTMLElement, atLatest: boolean): void {
  places.delete(chat);
  if (atLatest) return;
  const top = box.getBoundingClientRect().top;
  for (const turn of box.querySelectorAll<HTMLElement>('[data-turn]')) {
    const { top: turnTop, bottom } = turn.getBoundingClientRect();
    if (bottom <= top) continue;
    places.set(chat, { turnId: turn.dataset.turn ?? '', offset: turnTop - top });
    return;
  }
}

/**
 * Where to scroll `box` so the kept turn is where it was; none without a place,
 * or once its turn has gone. A turn that is shorter now than the reader was
 * into it (it was open, and folds again) is shown from its top.
 */
export function placeTop(chat: SessionChat, box: HTMLElement): number | null {
  const place = places.get(chat);
  if (!place) return null;
  const turn = box.querySelector(`[data-turn="${CSS.escape(place.turnId)}"]`);
  if (!turn) return null;
  const { top, height } = turn.getBoundingClientRect();
  const offset = -place.offset < height ? place.offset : 0;
  return box.scrollTop + top - box.getBoundingClientRect().top - offset;
}
