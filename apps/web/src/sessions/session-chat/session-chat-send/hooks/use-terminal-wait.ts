import { useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/**
 * How long the host may take to hear that a wait answered on a card here is
 * over: it reads most agents' screens every ten seconds.
 */
const HOST_HEARS_MS = 15_000;

/**
 * Whether to tell the reader that the agent waits on an answer only its
 * terminal can take: a plan to approve, a sign-in, the dialog of an agent the
 * chat does not read. `waitingSince` names the wait, as the host confirmed
 * it, and `carded` says the chat draws a card for one now. After that card
 * goes, the host still says it waits for a while, so nothing is told until it
 * had time to hear: a wait that lasts past that is another dialog.
 * `dismiss` stops telling of this wait.
 */
export function useTerminalWait(
  waitingSince: Date | null,
  carded: boolean,
): { told: boolean; dismiss: () => void } {
  const wait = waitingSince?.getTime() ?? null;
  const [cardedWait, setCardedWait] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  if (carded && wait !== null && cardedWait !== wait) setCardedWait(wait);

  const settling = !carded && wait !== null && cardedWait === wait;
  useTimeout(settling ? wait : null, HOST_HEARS_MS, () => setCardedWait(null));

  return {
    told: wait !== null && !carded && !settling && dismissed !== wait,
    dismiss: () => setDismissed(wait),
  };
}
