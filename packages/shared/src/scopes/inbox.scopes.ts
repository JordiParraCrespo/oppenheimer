import type { PermissionGroup } from './definition.js';

export const INBOX_GROUP: PermissionGroup = {
  resource: 'inbox',
  label: 'Inbox',
  description:
    "The credential owner's own Inbox marks: what they did to an item (done, low, snoozed, deleted).",
  // A person always has their own Inbox, like their own profile: no role
  // grants it, so no CASL rule backs it. The items it lists are read
  // through their own sources, under those sources' scopes.
  levels: {
    read: {
      scope: 'inbox:read',
      label: 'Read',
      description: "Read the owner's Inbox marks in the workspace.",
      policies: [],
    },
    write: {
      scope: 'inbox:write',
      label: 'Edit',
      description: "Mark, snooze and bring back the owner's Inbox items.",
      policies: [],
    },
  },
};

export const INBOX_REPORTS_GROUP: PermissionGroup = {
  resource: 'inbox-reports',
  label: 'Inbox reports',
  description:
    'Reports sent to the workspace’s Inbox: a problem with its pictures, and the answer the owner gives there.',
  // The key an unattended agent holds: it sends and reads reports and
  // reaches nothing else. Answering one is `inbox:write`, the owner's own
  // Inbox, so a key with only these two levels cannot answer what it asked.
  // Like `inbox`, no role grants it, so no CASL rule backs it.
  levels: {
    read: {
      scope: 'inbox-reports:read',
      label: 'Read',
      description: "Read reports sent to the Inbox, their pictures and the owner's answers",
      policies: [],
    },
    write: {
      scope: 'inbox-reports:write',
      label: 'Edit',
      description: "Send a report with pictures to the workspace's Inbox",
      policies: [],
    },
  },
};
