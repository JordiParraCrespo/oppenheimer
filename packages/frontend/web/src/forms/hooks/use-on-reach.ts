import { useEffect, useEffectEvent, useState } from 'react';

/**
 * Runs `reached` when the element given to the returned ref comes into view.
 *
 * Effects: an `IntersectionObserver` on that element, made afresh whenever
 * `watching` turns true again, so an element still in view then is reported
 * once more (an observer reports what it sees when it starts).
 */
export function useOnReach(
  reached: () => void,
  watching: boolean,
): (element: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const onReach = useEffectEvent(reached);
  useEffect(() => {
    if (!element || !watching || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onReach();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, watching]);
  return setElement;
}
