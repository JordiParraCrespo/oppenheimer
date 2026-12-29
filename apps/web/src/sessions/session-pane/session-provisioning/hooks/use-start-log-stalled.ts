import { type StartLogReadState, startLogStallDeadline } from '@oppenheimer/frontend-consumer';
import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/**
 * Whether the start log has failed long enough to say so
 * ({@link startLogStallDeadline}).
 *
 * A timer to the deadline, since no read may come to re-render the pane when
 * it passes (the workspace stream stands the poll down). It says which
 * deadline passed, the one it was set for and not the latest, so it is not a
 * `useTimeout`.
 */
export function useStartLogStalled(read: StartLogReadState): boolean {
  const [watchingSince] = useState(Date.now);
  const deadline = startLogStallDeadline(read, watchingSince);
  const [passed, setPassed] = useState<number | null>(null);

  useSubscription(deadline, () => {
    if (deadline === null) return;
    const timer = setTimeout(() => setPassed(deadline), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  });

  return deadline !== null && passed === deadline;
}
