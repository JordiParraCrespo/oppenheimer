import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s devices stands: when the last one signed in, and its id. */
export const profileSessionCursor = listCursorOf('profile-sessions', { key: isPrintedTimestamptz });
