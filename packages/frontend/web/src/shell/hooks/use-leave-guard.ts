import { unsavedInput } from '@oppenheimer/frontend-core';
import { useState } from 'react';

/** A way out of the page, and how its confirm names it. */
export interface Leave {
  title: string;
  confirmLabel: string;
  run: () => void;
}

/**
 * Every way out of the page one surface offers goes through `leave`: it runs
 * at once, unless an editor holds text saved nowhere, when it waits as
 * `leaving` for the person to confirm or cancel. One check, so no way out the
 * surface adds later can forget it.
 */
export function useLeaveGuard() {
  const [leaving, setLeaving] = useState<Leave | null>(null);
  return {
    leaving,
    leave(next: Leave) {
      if (unsavedInput.any()) setLeaving(next);
      else next.run();
    },
    confirm() {
      leaving?.run();
      setLeaving(null);
    },
    cancel() {
      setLeaving(null);
    },
  };
}
