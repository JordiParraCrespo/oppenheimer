import { isPrintedTimestamptz, listCursorOf } from '@oppenheimer/backend-ddd';

/** Where a walk down a person’s Slack apps stands: when the last one was connected, and its id. */
export const slackAccountCursor = listCursorOf('slack-accounts', { key: isPrintedTimestamptz });
