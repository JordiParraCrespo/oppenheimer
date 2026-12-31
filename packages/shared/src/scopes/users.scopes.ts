import type { PermissionGroup } from './definition.js';

export const USERS_GROUP: PermissionGroup = {
  resource: 'users',
  label: 'Users',
  description: 'The user directory.',
  levels: {
    read: {
      scope: 'users:read',
      label: 'Read',
      description: 'List and read user records.',
      policies: [{ action: 'read', subject: 'User' }],
    },
    write: {
      scope: 'users:write',
      label: 'Edit',
      description: 'Update and delete user records.',
      policies: [
        { action: 'create', subject: 'User' },
        { action: 'update', subject: 'User' },
        { action: 'delete', subject: 'User' },
      ],
    },
  },
};
