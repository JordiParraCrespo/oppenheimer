import { ArgumentInvalidException, CursorCodec, type KeysetCursor } from '@oppenheimer/backend-ddd';
import { INBOX_REPORT_STATUSES, type InboxReportStatus } from '@oppenheimer/shared';

/** What `decodeInboxReportCursor` accepts as a report id, before Postgres casts it. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where a walk of the reports in one status stands, as the client holds it:
 * opaque, base64url JSON of the status it was issued for, the last report's
 * `createdAt` as Postgres printed it (microseconds, which a `Date` would
 * drop) and its id.
 */
export function encodeInboxReportCursor(status: InboxReportStatus, after: KeysetCursor): string {
  return CursorCodec.encode({ s: status, k: after.key, i: after.id });
}

/**
 * A cursor back from the client, for the status it now asks for. Anything
 * this API did not issue for that status is a 400: a cursor from the open
 * reports compared against the answered ones would page through nonsense.
 */
export function decodeInboxReportCursor(text: string, status: InboxReportStatus): KeysetCursor {
  const invalid = () =>
    new ArgumentInvalidException('`cursor` is not a cursor this list issued for this status');
  const fields = CursorCodec.decode(text, ['s', 'k', 'i']);
  if (!fields) throw invalid();
  const { s, k, i } = fields;
  if (!(INBOX_REPORT_STATUSES as readonly string[]).includes(s) || !UUID_PATTERN.test(i)) {
    throw invalid();
  }
  if (s !== status) {
    throw new ArgumentInvalidException(
      `\`cursor\` was issued for status \`${s}\`; this request asks for \`${status}\``,
    );
  }
  return { key: k, id: i };
}
