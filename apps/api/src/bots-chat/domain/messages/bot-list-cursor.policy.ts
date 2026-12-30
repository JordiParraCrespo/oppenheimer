import {
  isPrintedTimestamptz,
  type KeysetCursor,
  type KeysetCursorPolicy,
  keysetCursorOf,
} from '@oppenheimer/backend-ddd/paging';
import {
  BOT_APPROVAL_STATUSES,
  BOT_FOLLOW_UP_STATUSES,
  type BotApprovalStatus,
  type BotFollowUpStatus,
} from '@oppenheimer/shared';

/** The scope a cursor stands for when the list was read in every status. */
const EVERY_STATUS = '*';

/** A bot's list cursor, for the status it is read in, or every status. */
export interface BotListCursor<S extends string> {
  encode(status: S | undefined, after: KeysetCursor): string;
  decode(text: string, status: S | undefined): KeysetCursor;
}

/**
 * Where a walk down one of a bot's lists stands, as the client holds it: the
 * shared keyset cursor, scoped by the status it was issued for (`*` for every
 * status), keyed by the last row's `createdAt` as Postgres printed it
 * (microseconds, which a `Date` would drop) and its id. The lists are ordered
 * newest first on `(createdAt, id)`, unique, so a row written or changed
 * between two pages is neither skipped nor read twice. Each list knows only
 * its own statuses, so a cursor of the approvals is refused by the follow-ups.
 */
function botListCursor<S extends string>(statuses: readonly S[]): BotListCursor<S> {
  const cursor: KeysetCursorPolicy<S | typeof EVERY_STATUS> = keysetCursorOf(
    [...statuses, EVERY_STATUS],
    'status',
    { key: isPrintedTimestamptz },
  );
  return {
    encode: (status, after) => cursor.encode(status ?? EVERY_STATUS, after),
    decode: (text, status) => cursor.decode(text, status ?? EVERY_STATUS),
  };
}

/** The cursor of a bot's approval cards. */
export const botApprovalListCursor = botListCursor<BotApprovalStatus>(BOT_APPROVAL_STATUSES);

/** The cursor of a bot's follow-ups. */
export const botFollowUpListCursor = botListCursor<BotFollowUpStatus>(BOT_FOLLOW_UP_STATUSES);
