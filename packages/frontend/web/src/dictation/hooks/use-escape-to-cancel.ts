import { type RefObject, useEffect, useEffectEvent } from 'react';

/** A popup the Escape belongs to: a dialog, a menu or a list open over the field. */
const POPUP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** Whether a key press lands in a field someone writes in: a search box, a name being edited. */
function inField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * Escape drops the recording under way, as the recorder's cancel does. It
 * listens in the capture phase and keeps the key, so the same press does
 * not also stop a bot's turn or interrupt a session's agent: the first
 * Escape drops the recording, the next one does what Escape does there.
 * The key is left alone while an input method composes, when it lands in
 * another field (the sidebar's search clears on Escape), and while a
 * dialog, menu or list the recorder is not inside is open, since there
 * Escape closes it. Off while nothing is being recorded (`onCancel` null).
 */
export function useEscapeToCancel(
  recorder: RefObject<HTMLElement | null>,
  onCancel: (() => void) | null,
): void {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (!onCancel || event.key !== 'Escape' || event.repeat || event.isComposing) return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    const own = recorder.current;
    const inside = (node: unknown) => node instanceof Node && own?.contains(node) === true;
    if (inField(event.target) && !inside(event.target)) return;
    for (const popup of document.querySelectorAll(POPUP)) {
      if (!popup.contains(own)) return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    onCancel();
  });

  const enabled = onCancel !== null;
  // Listens to the window's key presses, a DOM event outside React, while a recording is open.
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => press(event);
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [enabled]);
}
