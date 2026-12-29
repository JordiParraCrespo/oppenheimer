import { useState } from 'react';

/**
 * Whether the agent waits on an answer only its terminal can take: a plan to
 * approve, a sign-in, the dialog of an agent the chat does not read.
 * `waitingSince` names the wait, as the host confirmed it, and `carded` says
 * the chat draws a card for one now. A wait that had its card here is not
 * told again: the host hears of the answer seconds after the card has gone.
 */
export function useTerminalWait(waitingSince: Date | null, carded: boolean): boolean {
  const wait = waitingSince?.getTime() ?? null;
  const [answeredHere, setAnsweredHere] = useState<number | null>(null);
  if (carded && wait !== null && answeredHere !== wait) setAnsweredHere(wait);
  return wait !== null && !carded && answeredHere !== wait;
}
