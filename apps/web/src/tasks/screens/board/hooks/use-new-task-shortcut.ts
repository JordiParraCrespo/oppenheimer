import { useHotkey } from '@tanstack/react-hotkeys';

/** A dialog or a confirmation (`ConfirmDialog` is an alertdialog) open over the board. */
const MODAL = '[role="dialog"], [role="alertdialog"]';

/** Bare n opens New task outside fields, and not while a dialog is open. */
export function useNewTaskShortcut(onNew: () => void) {
  useHotkey(
    'N',
    (event) => {
      if (event.key !== 'n') return;
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      // Asked of the page, not the target: a confirmation whose buttons are
      // disabled while it deletes leaves the focus on the body.
      if (document.querySelector(MODAL)) return;
      event.preventDefault();
      onNew();
    },
    { preventDefault: false, stopPropagation: false },
  );
}
