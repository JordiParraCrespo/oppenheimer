import { useSubscription } from '@oppenheimer/frontend-core/react';
import { type RefObject, useState } from 'react';

export interface PointedEmoji {
  emoji: string;
  name: string;
}

/**
 * The emoji last under the pointer or the keyboard's focus inside `root`,
 * read off the cell's `data-emoji` and `data-emoji-name`; null until one
 * is, and again once the pointer leaves `root`. It listens to the grid's own
 * events from where the answer is drawn, so the grid never re-renders for it.
 */
export function usePointedEmoji(root: RefObject<HTMLElement | null>): PointedEmoji | null {
  const [pointed, setPointed] = useState<PointedEmoji | null>(null);
  useSubscription(root, () => {
    const box = root.current;
    if (!box) return;
    const read = (event: Event) => {
      const cell = (event.target as Element | null)?.closest<HTMLElement>('[data-emoji-name]');
      const emoji = cell?.dataset.emoji;
      const name = cell?.dataset.emojiName;
      // Between two cells (a gap, a heading) the last one stays, so the line does not blink.
      if (!emoji || !name) return;
      setPointed((previous) => (previous?.emoji === emoji ? previous : { emoji, name }));
    };
    const leave = () => setPointed(null);
    box.addEventListener('pointerover', read);
    box.addEventListener('focusin', read);
    box.addEventListener('pointerleave', leave);
    return () => {
      box.removeEventListener('pointerover', read);
      box.removeEventListener('focusin', read);
      box.removeEventListener('pointerleave', leave);
    };
  });
  return pointed;
}
