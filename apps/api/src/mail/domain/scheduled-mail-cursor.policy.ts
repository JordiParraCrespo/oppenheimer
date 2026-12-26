import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd/paging';

/**
 * Where a walk down the caller's scheduled mail stands, as the client holds
 * it: the shared list cursor of `scheduled`, keyed by the last send's
 * `scheduledFor` as Postgres printed it (microseconds, which a `Date` would
 * drop) and its id. The list is ordered soonest first on `(scheduledFor, id)`,
 * unique, so a send scheduled or cancelled between two pages is neither
 * skipped nor read twice. A cursor of another list, or one whose key is no
 * instant, is a 400 before it reaches Postgres's cast.
 */
const cursor = listCursorOf('scheduled', { key: isPrintedTimestamptz });

export const encodeScheduledMailCursor = cursor.encode;
export const decodeScheduledMailCursor = cursor.decode;
