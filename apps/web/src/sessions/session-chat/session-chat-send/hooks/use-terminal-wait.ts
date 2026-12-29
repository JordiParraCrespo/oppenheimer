import { useOnUnmount, useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import type { KnownWaits } from '../../../lib/known-waits';

/**
 * How long a permission dialog may take to reach the chat: it is read off the
 * terminal under it, which draws its screen again each time a session opens.
 */
const SCREEN_READ_MS = 3_000;

/**
 * How long the host may take to hear that a wait answered on a card here is
 * over: it reads most agents' screens every ten seconds.
 */
const HOST_HEARS_MS = 15_000;

/**
 * Whether to tell the reader that the agent waits on an answer only its
 * terminal can take: a plan to approve, a sign-in, the dialog of an agent the
 * chat does not read. `waitingSince` names the wait, as the host confirmed
 * it, and `carded` says the chat draws a card for one now. A wait is told
 * once it has gone without a card for long enough: for a card to come
 * (`SCREEN_READ_MS`), or, after one was answered, for the host to hear of it
 * (`HOST_HEARS_MS`), past which it is another dialog. `dismiss` stops telling
 * of this wait. `known` carries both over a visit to the terminal.
 */
export function useTerminalWait(
  waitingSince: Date | null,
  carded: boolean,
  known?: KnownWaits,
): { told: boolean; dismiss: () => void } {
  const wait = waitingSince?.getTime() ?? null;
  const [cardedWait, setCardedWait] = useState(() => known?.read().carded ?? null);
  const [dismissed, setDismissed] = useState(() => known?.read().dismissed ?? null);
  const [unexplained, setUnexplained] = useState<number | null>(null);
  if (carded && wait !== null && cardedWait !== wait) setCardedWait(wait);
  if (unexplained !== null && (carded || unexplained !== wait)) setUnexplained(null);

  const answered = cardedWait === wait;
  useTimeout(carded ? null : wait, answered ? HOST_HEARS_MS : SCREEN_READ_MS, () => {
    setCardedWait(null);
    setUnexplained(wait);
  });
  useOnUnmount(() => known?.keep({ carded: cardedWait, dismissed }));

  return {
    told: wait !== null && !carded && unexplained === wait && dismissed !== wait,
    dismiss: () => setDismissed(wait),
  };
}
