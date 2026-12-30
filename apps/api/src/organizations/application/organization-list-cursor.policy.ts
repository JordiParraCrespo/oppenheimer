import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s organizations stands: when the last one was created, and its id. */
export const organizationCursor = listCursorOf('organizations', { key: isPrintedTimestamptz });

/** Where a walk down a person’s workspaces, or an organization’s, stands. */
export const workspaceCursor = listCursorOf('workspaces', { key: isPrintedTimestamptz });

/** Where a walk down pending invitations stands: when the last one was sent, and its id. */
export const invitationCursor = listCursorOf('invitations', { key: isPrintedTimestamptz });
