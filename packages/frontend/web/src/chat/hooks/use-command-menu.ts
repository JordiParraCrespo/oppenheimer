import type { KeyboardEvent } from 'react';
import { useState } from 'react';
import type { SlashCommand } from '../lib/command-menu';

/**
 * A composer's `/` or `:` menu over its draft: while `query` is a command or
 * a shortcode being typed (the caller reads it off the draft, by its own grammar), the rows
 * `rowsFor` gives for it, in groups whose order is the keyboard's. Up and
 * Down move through every row, Tab or Enter picks one (Tab alone when
 * `enterPicks` is false, so Enter goes on to send), Escape closes the
 * menu for that draft; none of them while an IME is composing. The highlight belongs to what was typed, so a new
 * letter starts it at the top again with no effect to reset it.
 */
export function useCommandMenu<
  Row extends { id: string } = SlashCommand,
  Groups extends Record<string, readonly Row[]> = Record<string, readonly Row[]>,
>({
  draft,
  query,
  rowsFor,
  onPick,
  enterPicks = true,
}: {
  draft: string;
  query: string | null;
  rowsFor: (query: string) => Groups;
  onPick: (row: Row) => void;
  enterPicks?: boolean;
}) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ query: string; index: number } | null>(null);
  const groups = query !== null && dismissed !== draft ? rowsFor(query) : null;
  const items: Row[] = groups ? Object.values(groups).flat() : [];
  const open = items.length > 0;
  const index =
    highlight && highlight.query === query ? Math.min(highlight.index, items.length - 1) : 0;

  function onKeyDownCapture(event: KeyboardEvent<HTMLElement>) {
    // Keys that confirm or move an IME's composition are the IME's.
    if (!open || query === null || event.nativeEvent.isComposing) return;
    const move = (by: number) =>
      setHighlight({ query, index: (index + by + items.length) % items.length });
    const handled: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      Tab: () => items[index] && onPick(items[index]),
      ...(enterPicks ? { Enter: () => items[index] && onPick(items[index]) } : {}),
      Escape: () => setDismissed(draft),
    };
    const action = event.shiftKey ? undefined : handled[event.key];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  return { open, groups: open ? groups : null, highlighted: index, pick: onPick, onKeyDownCapture };
}
