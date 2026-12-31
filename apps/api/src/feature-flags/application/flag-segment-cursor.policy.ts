import { listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down the segments stands: the last one’s key, and its id. */
export const flagSegmentCursor = listCursorOf('flag-segments');
