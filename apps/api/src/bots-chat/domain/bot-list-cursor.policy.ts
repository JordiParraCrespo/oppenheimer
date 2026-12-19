import { ArgumentInvalidException, CursorCodec, type KeysetCursor } from '@oppenheimer/backend-ddd';

/** What a cursor accepts as a row id, before Postgres casts it. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A `timestamptz` as Postgres prints it (`2026-11-01 10:00:00.123456+00`), so the cast cannot fail. */
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

/** The filter a cursor stands for when the list was read in every status. */
const EVERY_STATUS = '*';

/**
 * Where a walk down one of a bot's lists (its approvals, its follow-ups)
 * stands, as the client holds it: opaque, base64url JSON of the status it was
 * issued for (`*` for every status), the last row's `createdAt` as Postgres
 * printed it (microseconds, which a `Date` would drop) and its id. The lists
 * are ordered newest first on `(createdAt, id)`, unique, so a row written or
 * changed between two pages is neither skipped nor read twice.
 */
export function encodeBotListCursor(status: string | undefined, after: KeysetCursor): string {
  return CursorCodec.encode({ s: status ?? EVERY_STATUS, k: after.key, i: after.id });
}

/**
 * A cursor back from the client, for the status it now asks for. Anything
 * this API did not issue for that filter is a 400: a cursor from the pending
 * approvals compared against all of them would page through nonsense.
 * `statuses` is the list's own set, so a cursor of the approvals is refused
 * by the follow-ups unless their statuses happen to share the word.
 */
export function decodeBotListCursor(
  text: string,
  status: string | undefined,
  statuses: readonly string[],
): KeysetCursor {
  const invalid = () =>
    new ArgumentInvalidException('`cursor` is not a cursor this list issued for this status');
  const fields = CursorCodec.decode(text, ['s', 'k', 'i']);
  if (!fields) throw invalid();
  const { s, k, i } = fields;
  if (
    (s !== EVERY_STATUS && !statuses.includes(s)) ||
    !UUID_PATTERN.test(i) ||
    !TIMESTAMP_PATTERN.test(k)
  ) {
    throw invalid();
  }
  const asked = status ?? EVERY_STATUS;
  if (s !== asked) {
    throw new ArgumentInvalidException(
      `\`cursor\` was issued for status \`${s}\`; this request asks for \`${asked}\``,
    );
  }
  return { key: k, id: i };
}
