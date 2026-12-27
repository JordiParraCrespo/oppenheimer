import { useGlobalEvent } from '@oppenheimer/design-system-web';
import { useRef, useState } from 'react';

/**
 * Full screen for one element: the browser's own where it has it, and
 * otherwise the element pinned over the whole window (Safari on iOS, which
 * takes only video full screen). Escape leaves either.
 */
export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [native, setNative] = useState(false);
  const [pinned, setPinned] = useState(false);

  // The document's full-screen element, which Escape and the browser's own
  // controls change behind this hook's back.
  useGlobalEvent('document', 'fullscreenchange', () =>
    setNative(ref.current !== null && document.fullscreenElement === ref.current),
  );

  // Escape for the pinned form, which the browser knows nothing of.
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setPinned(false);
  };
  useGlobalEvent('window', 'keydown', pinned ? onKey : null);

  const toggle = () => {
    const element = ref.current;
    if (!element) return;
    if (native) {
      void document.exitFullscreen();
      return;
    }
    if (pinned) {
      setPinned(false);
      return;
    }
    if (document.fullscreenEnabled && element.requestFullscreen) {
      element.requestFullscreen().catch(() => setPinned(true));
      return;
    }
    setPinned(true);
  };

  return { ref, active: native || pinned, pinned, toggle };
}
