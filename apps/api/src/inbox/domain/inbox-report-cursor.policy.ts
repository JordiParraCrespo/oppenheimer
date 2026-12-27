import {
  isPrintedTimestamptz,
  type KeysetCursor,
  keysetCursorOf,
} from '@oppenheimer/backend-ddd/paging';
import { INBOX_REPORT_STATUSES, type InboxReportStatus } from '@oppenheimer/shared';

/**
 * Where a walk of the reports in one status stands, as the client holds it:
 * opaque, base64url JSON of the status it was issued for, the last report's
 * `createdAt` as Postgres printed it (microseconds, which a `Date` would
 * drop) and its id.
 */
const cursor = keysetCursorOf(INBOX_REPORT_STATUSES, 'status', { key: isPrintedTimestamptz });

export function encodeInboxReportCursor(status: InboxReportStatus, after: KeysetCursor): string {
  return cursor.encode(status, after);
}

/**
 * A cursor back from the client, for the status it now asks for. Anything
 * this API did not issue for that status is a 400: a cursor from the open
 * reports compared against the answered ones would page through nonsense, and
 * a key that is no instant would fail Postgres's cast as a 500.
 */
export function decodeInboxReportCursor(text: string, status: InboxReportStatus): KeysetCursor {
  return cursor.decode(text, status);
}
