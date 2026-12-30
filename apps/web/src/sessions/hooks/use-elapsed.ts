import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useSubscription } from '@oppenheimer/frontend-core/react';
import { formatElapsed } from '@oppenheimer/frontend-web';
import { useState } from 'react';

/**
 * How long something has been going on, as a clock that ticks.
 *
 * The interval is the point: a provisioning pane whose clock is frozen reads
 * as a hung app, and the one number that says "the host is still being waited
 * on" is the one nobody has to refresh to see move. It stops when `ticking`
 * goes false — a failed start has a duration, not a clock. `format` writes it;
 * a stopwatch (`formatElapsed`) unless the caller's frame says otherwise.
 *
 * The interval is this reader's own, not `useNow`'s: that clock is shared and
 * can be most of a second behind when a reader joins it, which would open a
 * start that has just begun on a time before it.
 */
export function useElapsed(
  since: Date,
  ticking = true,
  format: (ms: number) => string = formatElapsed,
): string {
  const [now, setNow] = useState(() => Date.now());

  useSubscription(ticking ? 'ticking' : null, () => {
    // A second is the resolution the pane shows; anything finer is a render
    // per frame for a number that did not change.
    const id = setInterval(() => setNow(Date.now()), CORE_CONFIG.clock.everySecondMs);
    return () => clearInterval(id);
  });

  return format(now - since.getTime());
}
