import type { SyntheticEvent } from 'react';
import { useRef, useState } from 'react';

/**
 * Where the caret is in a composer's textarea, read from the field's own
 * events, which bubble to the box that spreads `track` (`onInput`,
 * `onSelect`, `onKeyUp`, `onMouseUp`), so any composer serves without handing
 * its ref up. A selection, or the field losing focus, reads as no caret.
 * `onMove` hears each move with the field and the box, for a menu that opens
 * over what is typed. `place` puts the caret at `at` once the new text has
 * rendered, so it is not left at the text's end.
 */
export function useFieldCaret(
  onMove?: (field: HTMLTextAreaElement, box: HTMLElement, caret: number | null) => void,
) {
  const [caret, setCaret] = useState<number | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);

  function onCaret(event: SyntheticEvent<HTMLElement>) {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    field.current = target;
    const at = target.selectionStart === target.selectionEnd ? target.selectionStart : null;
    setCaret(at);
    onMove?.(target, event.currentTarget, at);
  }

  function onBlur(event: SyntheticEvent<HTMLElement>) {
    if (event.target instanceof HTMLTextAreaElement) setCaret(null);
  }

  function place(at: number) {
    setCaret(at);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(at, at);
    });
  }

  return {
    caret,
    place,
    track: { onInput: onCaret, onSelect: onCaret, onKeyUp: onCaret, onMouseUp: onCaret, onBlur },
  };
}
