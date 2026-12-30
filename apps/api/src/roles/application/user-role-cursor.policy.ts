import { listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s roles stands: the last one’s name, and its id. */
export const userRoleCursor = listCursorOf('user-roles');
