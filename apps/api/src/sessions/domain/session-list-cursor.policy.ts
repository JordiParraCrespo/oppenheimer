import { keysetCursorOf } from '@oppenheimer/backend-ddd';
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
 * for `recent` compared against `name` keys would page through nonsense.
 */
export function decodeSessionListCursor(text: string, sort: SessionSortDto): SessionListCursor {
  return { sort, ...cursor.decode(text, sort) };
}
