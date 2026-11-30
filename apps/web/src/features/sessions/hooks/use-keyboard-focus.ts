import { useEffect, useRef, useState } from 'react';

/**
 * Tracks whether a control was focused by keyboard rather than a pointer
 * press. Native text inputs always match `:focus-visible` on click, so a
 * borderless inline field that wants an outline only on Tab uses this.
 *
 * Effect: a capture-phase `keydown` listener on `window` so a pointer press
 * whose drag missed the control does not swallow the next Tab's focus ring.
 */
export function useKeyboardFocus() {
  const pointer = useRef(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const clear = () => {
      pointer.current = false;
    };
    window.addEventListener('keydown', clear, { capture: true });
    return () => window.removeEventListener('keydown', clear, { capture: true });
  }, []);

  return {
    focused,
    onPointerDown: () => {
      pointer.current = true;
      setFocused(false);
    },
    onFocus: () => {
      setFocused(!pointer.current);
      pointer.current = false;
    },
    onBlur: () => {
      pointer.current = false;
      setFocused(false);
    },
  };
}
