import {
  ArgumentInvalidException,
  CursorCodec,
  isPrintedTimestamptz,
  isUuidText,
  type KeysetCursor,
} from '@oppenheimer/backend-ddd';

/** The list a cursor of this policy pages: the facts about the caller their bots keep. */
const PERSON_FACTS_LIST = 'person-facts';

/**
 * Where a walk down the facts about the caller stands, as the client holds
 * it: opaque, base64url JSON of the list it was issued for, the last fact's
 * `createdAt` as Postgres printed it (microseconds, which a `Date` would drop)
 * and its id. The list is ordered newest first on `(createdAt, id)`, unique
 * across every bot, so a fact saved or forgotten between two pages is neither
 * skipped nor read twice.
 */
export function encodePersonFactCursor(after: KeysetCursor): string {
  return CursorCodec.encode({ l: PERSON_FACTS_LIST, k: after.key, i: after.id });
}

/**
 * A cursor back from the client. Anything this list did not issue is a 400:
 * a cursor of another list, or one whose key is no instant, never reaches
 * Postgres's cast.
 */
export function decodePersonFactCursor(text: string): KeysetCursor {
  const fields = CursorCodec.decode(text, ['l', 'k', 'i']);
  if (
    !fields ||
    fields.l !== PERSON_FACTS_LIST ||
    !isUuidText(fields.i) ||
    !isPrintedTimestamptz(fields.k)
  ) {
    throw new ArgumentInvalidException(
      '`cursor` is not a cursor the list of facts about you issued',
    );
  }
  return { key: fields.k, id: fields.i };
}
