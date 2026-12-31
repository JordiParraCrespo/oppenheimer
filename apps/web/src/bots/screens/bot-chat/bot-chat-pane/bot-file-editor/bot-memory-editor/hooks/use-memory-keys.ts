import { useHotkey } from '@tanstack/react-hotkeys';
import type { useMemoryDraft } from './use-memory-draft';
import type { useMemoryLines } from './use-memory-lines';

/** Leaves the key to whoever else hears it, and answers it only when it is the document's. */
const QUIET = { preventDefault: false, stopPropagation: false } as const;

/**
 * Save, undo and redo while the memory is open, wherever the focus is but in
 * another field: a line that goes, or the menu, takes it out of the document.
 */
export function useMemoryKeys(
  memory: ReturnType<typeof useMemoryDraft>,
  lines: ReturnType<typeof useMemoryLines>,
) {
  const answer = (run: () => void) => (event: globalThis.KeyboardEvent) => {
    if (!lines.hears(event.target)) return;
    event.preventDefault();
    run();
  };
  useHotkey(
    'Mod+S',
    answer(() => memory.save(lines.at)),
    QUIET,
  );
  useHotkey('Mod+Z', answer(lines.undo), QUIET);
  useHotkey('Mod+Shift+Z', answer(lines.redo), QUIET);
  useHotkey('Mod+Y', answer(lines.redo), QUIET);
}
