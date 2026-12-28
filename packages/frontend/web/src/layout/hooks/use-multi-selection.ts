import { useGlobalEvent } from '@oppenheimer/design-system-web';
import { useState } from 'react';

/**
 * The rows (or cards) picked for a bulk action, as keys of the pickable ones
 * shown, in `shown`'s order. A key that leaves the list (changed from another
 * tab, filtered out, deleted) leaves the selection with it. A shift-click
 * selects the run from the last one clicked; Escape clears it all. The Inbox
 * and Projects share it, so every bulk list picks the same way.
 */
export function useMultiSelection(shown: readonly string[]) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const keys = shown.filter((key) => picked.has(key));
  const selected = new Set(keys);
  const any = keys.length > 0;
  // A row that left the list leaves the selection for good, so it is not
  // selected again when a search or filter brings it back.
  if (selected.size !== picked.size) setPicked(selected);

  const clear = () => {
    setPicked(new Set());
    setAnchor(null);
  };
  const clearOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) clear();
  };
  useGlobalEvent('document', 'keydown', any ? clearOnEscape : null);

  const toggle = (key: string, on: boolean, range = false) => {
    const from = range && anchor !== null ? shown.indexOf(anchor) : -1;
    const to = shown.indexOf(key);
    const run =
      from >= 0 && to >= 0 ? shown.slice(Math.min(from, to), Math.max(from, to) + 1) : [key];
    const next = new Set(selected);
    for (const each of run) {
      if (on) next.add(each);
      else next.delete(each);
    }
    setPicked(next);
    setAnchor(key);
  };

  return {
    keys,
    has: (key: string) => selected.has(key),
    any,
    all: any && keys.length === shown.length,
    toggle,
    /** A row's checkbox changed: a shift-click picks the run from the last one. */
    check(key: string, on: boolean, event?: Event) {
      toggle(key, on, event instanceof MouseEvent && event.shiftKey);
    },
    /**
     * A click on a card that opens something: while anything is picked it
     * toggles the card instead, so a grid being picked is not left by a slip.
     */
    clickCard(key: string, event: { preventDefault: () => void; shiftKey: boolean }) {
      if (!any) return;
      event.preventDefault();
      toggle(key, !selected.has(key), event.shiftKey);
    },
    toggleAll() {
      setPicked(any && keys.length === shown.length ? new Set() : new Set(shown));
      setAnchor(null);
    },
    /** Keep only these picked: the ones a bulk action failed on. */
    keep(left: readonly string[]) {
      setPicked(new Set(left));
      setAnchor(null);
    },
    clear,
  };
}

export type MultiSelection = ReturnType<typeof useMultiSelection>;
