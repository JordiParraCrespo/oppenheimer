import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down an account’s sessions stands: when the last one signed in, and its id. */
export const accountSessionCursor = listCursorOf('account-sessions', { key: isPrintedTimestamptz });
