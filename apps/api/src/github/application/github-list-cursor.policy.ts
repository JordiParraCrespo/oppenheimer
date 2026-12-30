import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s GitHub tokens stands: when the last one was added, and its id. */
export const githubTokenCursor = listCursorOf('github-tokens', { key: isPrintedTimestamptz });

/** Where a walk down a workspace’s installations stands: when the last one was connected, and its id. */
export const installationCursor = listCursorOf('installations', { key: isPrintedTimestamptz });
