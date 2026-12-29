import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * False for the first frame a mark is on screen and true from the next, so a
 * bar or a ring can grow from nothing to its value with a CSS transition. A
 * reader who asked for less motion gets the value at once.
 */
export function useRevealed(): boolean {
  const [revealed, setRevealed] = useState(reducedMotion);
  useSubscription(revealed ? null : 'hidden', () => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setRevealed(true));
    });
    return () => cancelAnimationFrame(frame);
  });
  return revealed;
}

/**
 * A figure counting up from zero to `target` over `duration`, eased out, the
 * first time it is shown; the target itself after that and for a reader who
 * asked for less motion. A whole target counts in whole steps, and one that
 * changes on the way starts the count again.
 */
export function useCountUp(target: number, duration = 700): number {
  /** Where the count is; `null` once it is over, or was never to run. */
  const [count, setCount] = useState<number | null>(() => (reducedMotion() ? null : 0));
  useSubscription(count === null ? null : `${target}:${duration}`, () => {
    const start = performance.now();
    const whole = Number.isInteger(target);
    const tick = (now: number) => {
      const passed = now - start;
      if (passed >= duration) {
        setCount(null);
        return;
      }
      const next = target * (1 - (1 - passed / duration) ** 3);
      setCount(whole ? Math.round(next) : next);
      frame = requestAnimationFrame(tick);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });
  return count ?? target;
}
