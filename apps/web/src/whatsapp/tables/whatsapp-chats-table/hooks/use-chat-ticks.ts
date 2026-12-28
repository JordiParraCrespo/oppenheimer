import { useState } from 'react';
import type { Ticks } from '../whatsapp-chats-bulk';

/**
 * The chats ticked to answer together, across pages. Each tick is a symbol of
 * its own, so a bulk answer clears only the ticks it answered (`settle`) and
 * not one put back since.
 */
export function useChatTicks() {
  const [ticked, setTicked] = useState<Ticks>(new Map());

  return {
    ticked,
    clear: () => setTicked(new Map()),
    tick: (chatId: string, on: boolean) =>
      setTicked((previous) => {
        const next = new Map(previous);
        if (on) next.set(chatId, Symbol(chatId));
        else next.delete(chatId);
        return next;
      }),
    /** Ticks every chat of a page, or none; one already ticked keeps its tick. */
    tickAll: (chatIds: readonly string[], on: boolean) =>
      setTicked((previous) => {
        const next = new Map(previous);
        for (const id of chatIds) {
          if (!on) next.delete(id);
          else if (!next.has(id)) next.set(id, Symbol(id));
        }
        return next;
      }),
    settle: (answered: Ticks) =>
      setTicked(
        (current) => new Map([...current].filter(([id, tick]) => answered.get(id) !== tick)),
      ),
  };
}
