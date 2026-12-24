import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s API tokens stands: when the last one was minted, and its id. */
export const apiTokenCursor = listCursorOf('api-tokens', { key: isPrintedTimestamptz });
