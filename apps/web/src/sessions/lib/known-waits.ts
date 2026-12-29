import { createKept, type Kept } from './kept';

/** The waits the chat has dealt with, each named by when the host confirmed it. */
interface Waits {
  /** The one a card of the chat answered, which the host may still call waiting. */
  carded: number | null;
  /** The one the reader said to stop telling of. */
  dismissed: number | null;
}

/** What the chat knew of its agent's waits when its view went away, for the one that comes back. */
export type KnownWaits = Kept<Waits>;

export function createKnownWaits(): KnownWaits {
  return createKept<Waits>({ carded: null, dismissed: null });
}
