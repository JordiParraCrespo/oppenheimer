import { listCursorOf } from '@oppenheimer/backend-ddd';

/** Postgres stores no NUL in a text, so no row's key holds one; sent there it is an error, not a miss. */
const isStoredText = (key: string) => !key.includes('\0');

/** Where a walk down the segments stands: the last one’s key, and its id. */
export const flagSegmentCursor = listCursorOf('flag-segments', { key: isStoredText });
