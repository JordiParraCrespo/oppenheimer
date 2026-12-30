import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd/paging';

/**
 * Where a walk down the milestones list stands, as the client holds it: the
 * shared list cursor of `milestones`, keyed by the last milestone's `createdAt`
 * as Postgres printed it (microseconds, which a `Date` would drop) and its id.
 * The list is ordered oldest first on `(createdAt, id)`, unique, so a milestone
 * made or deleted between two pages is neither skipped nor read twice. A cursor
 * of another list, or one whose key is no instant, is a 400 before it reaches
 * Postgres's cast.
 */
const cursor = listCursorOf('milestones', { key: isPrintedTimestamptz });

export const encodeMilestoneListCursor = cursor.encode;
export const decodeMilestoneListCursor = cursor.decode;
