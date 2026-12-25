import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd/paging';

/**
 * Where a walk down the facts about the caller stands, as the client holds
 * it: the shared list cursor of `person-facts`, keyed by the last fact's
 * `createdAt` as Postgres printed it (microseconds, which a `Date` would drop)
 * and its id. The list is ordered newest first on `(createdAt, id)`, unique
 * across every bot, so a fact saved or forgotten between two pages is neither
 * skipped nor read twice. A cursor of another list, or one whose key is no
 * instant, is a 400 before it reaches Postgres's cast.
 */
const cursor = listCursorOf('person-facts', { key: isPrintedTimestamptz });

export const encodePersonFactCursor = cursor.encode;
export const decodePersonFactCursor = cursor.decode;
