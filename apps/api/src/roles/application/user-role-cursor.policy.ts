import { listCursorOf } from '@oppenheimer/backend-ddd';

/** Postgres stores no NUL in a text, so no row's key holds one; sent there it is an error, not a miss. */
const isStoredText = (key: string) => !key.includes('\0');

/** Where a walk down a person’s roles stands: the last one’s name, and its id. */
export const userRoleCursor = listCursorOf('user-roles', { key: isStoredText });
