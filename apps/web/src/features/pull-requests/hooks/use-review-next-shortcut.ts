import { useHotkey } from '@tanstack/react-hotkeys';

/** N opens the next pull request to review, off while typing. */
export function useReviewNextShortcut(onNext: (() => void) | undefined) {
  useHotkey(
    { default: 'N', alternates: ['Shift+N'] },
    (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      event.preventDefault();
      onNext?.();
    },
    { enabled: !!onNext, preventDefault: false, stopPropagation: false },
  );
}
