import type { PermissionGroup } from './definition.js';

export const MAIL_GROUP: PermissionGroup = {
  resource: 'mail',
  label: 'Mail',
  description: 'The caller’s own Gmail accounts, as their bots work them.',
  levels: {
    read: {
      scope: 'mail:read',
      label: 'Read',
      description: 'List the caller’s own Gmail connections.',
      policies: [{ action: 'read', subject: 'Mail' }],
    },
    write: {
      scope: 'mail:write',
      label: 'Edit',
      description: 'Connect, rename and disconnect the caller’s own Gmail accounts.',
      policies: [
        { action: 'create', subject: 'Mail' },
        { action: 'update', subject: 'Mail' },
        { action: 'delete', subject: 'Mail' },
      ],
    },
  },
};
