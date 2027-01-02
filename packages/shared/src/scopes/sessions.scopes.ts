import type { PermissionGroup } from './definition.js';

export const SESSIONS_GROUP: PermissionGroup = {
  resource: 'sessions',
  label: 'Sessions',
  description: 'Sessions, their checkouts, their event log, and opening a terminal on one.',
  levels: {
    read: {
      scope: 'sessions:read',
      label: 'Read',
      description: 'List sessions, read one, and read its event log.',
      policies: [{ action: 'read', subject: 'Session' }],
    },
    write: {
      scope: 'sessions:write',
      label: 'Edit',
      description:
        'Create, rename, stop, restart and close sessions, change their checkouts, and open a terminal.',
      // Opening a terminal is `update Session`, not a fourth verb. The model
      // is CRUD plus `manage`, and what keeps a read-only credential from
      // opening a PTY is that the attach route requires this level — not a
      // bespoke action that `KNOWN_ACTIONS` and the seed would both have to
      // learn.
      policies: [
        { action: 'create', subject: 'Session' },
        { action: 'update', subject: 'Session' },
        { action: 'delete', subject: 'Session' },
      ],
    },
  },
};

export const CLOUD_CHAT_GROUP: PermissionGroup = {
  resource: 'cloud-chat',
  label: 'Cloud session chat',
  description:
    'The chat of the workspace’s Claude Code cloud sessions: what the hooks in a cloud session send and collect, and nothing else of a session.',
  // A key that sits in a cloud environment's plain-text variables, so it
  // reaches only the two hook endpoints and the chat read: it cannot create,
  // stop or delete a session, or open a terminal, which `sessions:write`
  // can. Granting it takes the same rule as editing a session.
  levels: {
    read: {
      scope: 'cloud-chat:read',
      label: 'Read',
      description: 'Read a Claude Code cloud session’s chat and the replies typed to it.',
      policies: [{ action: 'read', subject: 'Session' }],
    },
    write: {
      scope: 'cloud-chat:write',
      label: 'Edit',
      description:
        'Send a Claude Code cloud session’s transcript, and collect the replies typed to its agent.',
      policies: [{ action: 'update', subject: 'Session' }],
    },
  },
};
