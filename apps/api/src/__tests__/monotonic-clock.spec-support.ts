import { vi } from 'vitest';

/**
 * The monotonic clock (`performance.now()`), moved by hand: how long passed,
 * whatever time the wall clock says it is. `vi.restoreAllMocks()` gives the
 * real one back.
 */
export function monotonicClock(): { advance: (ms: number) => void } {
  let at = 5_000;
  vi.spyOn(performance, 'now').mockImplementation(() => at);
  return {
    advance: (ms) => {
      at += ms;
    },
  };
}
