import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a workspace’s notices stands: when the last one came, and its id. */
export const botNoticeCursor = listCursorOf('bot-notices', { key: isPrintedTimestamptz });
