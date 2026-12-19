import {
  ArgumentInvalidException,
  CursorCodec,
  isPrintedTimestamptz,
  isUuidText,
  type KeysetCursor,
} from '@oppenheimer/backend-ddd';

/** The list a cursor of this policy pages: the caller's sends still waiting. */
const SCHEDULED_LIST = 'scheduled';

/**
 * Where a walk down the caller's scheduled mail stands, as the client holds
 * it: opaque, base64url JSON of the list it was issued for, the last send's
 * `scheduledFor` as Postgres printed it (microseconds, which a `Date` would
 * drop) and its id. The list is ordered soonest first on `(scheduledFor, id)`,
 * unique, so a send scheduled or cancelled between two pages is neither
 * skipped nor read twice.
 */
export function encodeScheduledMailCursor(after: KeysetCursor): string {
  return CursorCodec.encode({ l: SCHEDULED_LIST, k: after.key, i: after.id });
}

/**
 * A cursor back from the client. Anything this list did not issue is a 400:
 * a cursor of another list, or one whose key is no instant, never reaches
 * Postgres's cast.
 */
export function decodeScheduledMailCursor(text: string): KeysetCursor {
  const fields = CursorCodec.decode(text, ['l', 'k', 'i']);
  if (
    !fields ||
    fields.l !== SCHEDULED_LIST ||
    !isUuidText(fields.i) ||
    !isPrintedTimestamptz(fields.k)
  ) {
    throw new ArgumentInvalidException('`cursor` is not a cursor the scheduled mail list issued');
  }
  return { key: fields.k, id: fields.i };
}
