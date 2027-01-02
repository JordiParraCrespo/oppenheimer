import { ArgumentInvalidException } from '@oppenheimer/backend-ddd/domain';
import { isPrintedTimestamptz, keysetCursorOf } from '@oppenheimer/backend-ddd/paging';
import { SESSION_SORTS, type SessionSortDto } from '@oppenheimer/shared';

/**
 * Where a keyset walk of the list stands: the sort it was issued for, the last
 * row's sort key as Postgres printed it, and the last row's id.
 */
export interface SessionListCursor {
  sort: SessionSortDto;
  key: string;
  id: string;
}

const cursor = keysetCursorOf(SESSION_SORTS, 'sort');

/** Whether a sort's key is an instant; a name is any text Postgres stores. */
const KEYED_BY_INSTANT: Record<SessionSortDto, boolean> = {
  recent: true,
  oldest: true,
  name: false,
};

/**
 * The list's cursor as the client holds it: opaque, base64url JSON of the sort
 * it was issued for, the last row's sort key and its id. The key is the text
 * Postgres printed, never a JavaScript `Date`, because a `Date` keeps
 * milliseconds and a `timestamptz` keeps microseconds — a truncated key would
 * skip the rows that share its millisecond.
 */
export function encodeSessionListCursor(after: SessionListCursor): string {
  return cursor.encode(after.sort, after);
}

/**
 * A cursor back from the client, for the sort it is now asking in. Anything
 * that is not one this API issued for that sort is a 400: a cursor issued
 * for `recent` compared against `name` keys would page through nonsense, and a
 * key that is no instant, in a sort by time, would fail Postgres's cast as a 500.
 *
 * Whether the key is an instant is checked here and not by `keysetCursorOf`,
 * whose `key` check knows no sort and runs before the one that names both sorts
 * of a mismatched cursor.
 */
export function decodeSessionListCursor(text: string, sort: SessionSortDto): SessionListCursor {
  const after = cursor.decode(text, sort);
  if (KEYED_BY_INSTANT[sort] && !isPrintedTimestamptz(after.key)) {
    throw new ArgumentInvalidException('`cursor` is not a cursor this list issued for this sort');
  }
  return { sort, ...after };
}
