import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s marks stands: when the last one was set, and its id. */
export const inboxMarkCursor = listCursorOf('inbox-marks', { key: isPrintedTimestamptz });
