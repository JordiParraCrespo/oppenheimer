/**
 * How many turns the chat draws, and how many more each scroll near its
 * top adds: a session that has run all day keeps hundreds, and drawing every
 * one makes each line the agent writes cost the whole conversation's layout.
 */
export const TURNS_SHOWN = 40;

/**
 * The first turn drawn while the reader is up in the chat: held by its id, so
 * a page of older turns put before it moves nothing; by its distance from the
 * end if that page made it a turn of another id.
 */
export interface HeldTurn {
  id: string;
  fromEnd: number;
}

/** The turn at `at`, to hold. */
export function heldTurn(ids: readonly string[], at: number): HeldTurn {
  return { id: ids[at] ?? '', fromEnd: ids.length - at };
}

/** Where the drawn window starts while it follows the end. */
export function followingFrom(ids: readonly string[]): number {
  return Math.max(0, ids.length - TURNS_SHOWN);
}

/** The index of the first turn drawn: the held one, else the one that follows the end. */
export function firstDrawn(ids: readonly string[], held: HeldTurn | null): number {
  if (!held) return followingFrom(ids);
  const at = ids.indexOf(held.id);
  return at >= 0 ? at : Math.max(0, ids.length - held.fromEnd);
}
