import { useHotkey } from '@tanstack/react-hotkeys';

/** Bare n opens New task outside fields and dialogs. */
export function useNewTaskShortcut(onNew: () => void) {
  useHotkey(
    'N',
    (event) => {
      if (event.key !== 'n') return;
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
      )
        return;
      event.preventDefault();
      onNew();
    },
    { preventDefault: false, stopPropagation: false },
  );
}
