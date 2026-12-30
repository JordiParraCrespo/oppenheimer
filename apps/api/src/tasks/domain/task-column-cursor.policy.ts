import { ArgumentInvalidException } from '@oppenheimer/backend-ddd/domain';
import { CursorCodec } from '@oppenheimer/backend-ddd/paging';
import { TASK_STATUSES, type TaskStatus } from '@oppenheimer/shared';
import { isRank } from './task-rank.policy';

/** The longest key a task holds (`task.rank` is `varchar(128)`). */
const RANK_MAX = 128;

/**
 * Where a walk down one board column stands, as the client holds it: opaque,
 * base64url JSON of the column it was issued for and the last card's rank.
 *
 * A column is ordered by `rank` alone, byte by byte, and `UQ_task_rank` makes a
 * rank unique within an organization's column, so the rank is the whole key: a
 * card moved, added or removed between two pages is neither skipped nor read
 * twice, unless it moved to a place above the cursor, where the page already
 * read stands for it until the column is read again.
 */
export function encodeTaskColumnCursor(status: TaskStatus, afterRank: string): string {
  return CursorCodec.encode({ s: status, r: afterRank });
}

/**
 * A cursor back from the client, for the column it now asks for: the rank to
 * read after. Anything this API did not issue for that column is a 400: a
 * cursor from To do compared against Done would page through nonsense.
 */
export function decodeTaskColumnCursor(text: string, status: TaskStatus): string {
  const invalid = () => new ArgumentInvalidException('`cursor` is not a cursor this column issued');
  const fields = CursorCodec.decode(text, ['s', 'r']);
  if (!fields) throw invalid();
  const { s, r } = fields;
  if (!isStatus(s) || !isRankKey(r)) throw invalid();
  if (s !== status) {
    throw new ArgumentInvalidException(
      `\`cursor\` was issued for the \`${s}\` column; this request asks for \`${status}\``,
    );
  }
  return r;
}

/**
 * Where a walk of the task list (`GET /tasks`) stands: the last task's column
 * and rank, board order's whole key, since a rank is unique in its column.
 * Its fields are named apart from a column's (`t`, not `s`), so neither read
 * takes the other's cursor.
 */
export function encodeTaskListCursor(after: { status: TaskStatus; rank: string }): string {
  return CursorCodec.encode({ t: after.status, r: after.rank });
}

/** A list cursor back from the client; anything this API did not issue for the list is a 400. */
export function decodeTaskListCursor(text: string): { status: TaskStatus; rank: string } {
  const fields = CursorCodec.decode(text, ['t', 'r']);
  if (!fields || !isStatus(fields.t) || !isRankKey(fields.r)) {
    throw new ArgumentInvalidException('`cursor` is not a cursor this list issued');
  }
  return { status: fields.t, rank: fields.r };
}

function isStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}

function isRankKey(value: string): boolean {
  return isRank(value) && value.length <= RANK_MAX;
}
