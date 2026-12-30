import type { SessionChat } from '@oppenheimer/frontend-consumer';
import { useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import { type RefObject, useRef } from 'react';
import { keepPlace, placeTop } from '../../lib/reader-place';

/**
 * Puts a reader who left the session while up in its chat back on the turn
 * they were on, before the chat is painted, and notes where they are as they
 * leave. Once per pane: a chat hidden behind the terminal keeps its own scroll.
 */
export function useKeptPlace({
  chat,
  scroller,
  atLatest,
  jump,
}: {
  chat: SessionChat;
  scroller: RefObject<HTMLElement | null>;
  atLatest: boolean;
  /** `useStickToBottom`'s, which stops following the end. */
  jump: (top: number) => void;
}): void {
  const latest = useLatest(atLatest);
  const restored = useRef(false);
  useSubscription(
    chat,
    () => {
      const box = scroller.current;
      if (!box) return;
      const top = restored.current ? null : placeTop(chat, box);
      restored.current = true;
      if (top !== null) jump(top);
      return () => keepPlace(chat, box, latest.current);
    },
    { beforePaint: true },
  );
}
