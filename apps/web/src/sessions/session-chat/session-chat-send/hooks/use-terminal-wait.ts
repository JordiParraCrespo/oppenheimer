import { useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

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

/** The wait the chat read off the terminal itself, named apart from the host's, which go by when they began. */
const ON_SCREEN = -1;

/**
 * Whether to tell the reader that the agent waits on an answer only its
 * terminal can take: a plan to approve, a sign-in, the dialog of an agent the
 * chat does not read. `waitingSince` names the wait, as the host confirmed
 * it, and `carded` says the chat draws a card for one now. A wait is told
 * once it has gone without a card for long enough: for a card to come
 * (`SCREEN_READ_MS`), or, after one was answered, for the host to hear of it
 * (`HOST_HEARS_MS`), past which it is another dialog. `asking` says the agent's
 * screen ends on a question now, which is known before the host hears of it.
 * `dismiss` stops telling of this wait.
 */
export function useTerminalWait(
  waitingSince: Date | null,
  carded: boolean,
  asking = false,
): { told: boolean; dismiss: () => void } {
  const hosted = waitingSince?.getTime() ?? null;
  const wait = asking ? ON_SCREEN : hosted;
  const [cardedWait, setCardedWait] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [unexplained, setUnexplained] = useState<number | null>(null);
  // Seen here, by a card or on the screen: what the host still says after is that one.
  if ((carded || asking) && hosted !== null && cardedWait !== hosted) setCardedWait(hosted);
  if (!asking && dismissed === ON_SCREEN) setDismissed(null);
  if (unexplained !== null && (carded || unexplained !== wait)) setUnexplained(null);

  const answered = cardedWait === wait;
  useTimeout(carded ? null : wait, answered ? HOST_HEARS_MS : SCREEN_READ_MS, () => {
    setCardedWait(null);
    setUnexplained(wait);
  });

  return {
    told: wait !== null && !carded && unexplained === wait && dismissed !== wait,
    dismiss: () => setDismissed(wait),
  };
}
