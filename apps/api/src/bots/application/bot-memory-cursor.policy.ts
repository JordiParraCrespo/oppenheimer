import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down what one bot remembers stands: when the last fact was saved, and its id. */
export const botMemoryCursor = listCursorOf('bot-memory', { key: isPrintedTimestamptz });
