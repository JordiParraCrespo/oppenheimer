import { useHotkey } from '@tanstack/react-hotkeys';
import type { RefObject } from 'react';

/** Search the whole chat, including undrawn turns, only while focus is inside it. */
export function useFindKey(root: RefObject<HTMLElement | null>, onFind: () => void): void {
  useHotkey('Mod+F', onFind, { target: root, stopPropagation: false });
}
