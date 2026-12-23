import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd/paging';

/**
 * Where a walk down the projects list stands, as the client holds it: the
 * shared list cursor of `projects`, keyed by the last project's `createdAt` as
 * Postgres printed it (microseconds, which a `Date` would drop) and its id. The
 * list is ordered newest first on `(createdAt, id)`, unique, so a project made
 * or archived between two pages is neither skipped nor read twice. A cursor of
 * another list, or one whose key is no instant, is a 400 before it reaches
 * Postgres's cast.
 */
const cursor = listCursorOf('projects', { key: isPrintedTimestamptz });

export const encodeProjectListCursor = cursor.encode;
export const decodeProjectListCursor = cursor.decode;
