import type { PermissionGroup } from './definition.js';

export const ROLES_GROUP: PermissionGroup = {
  resource: 'roles',
  label: 'Roles & permissions',
  description: 'Role definitions and the permissions attached to them.',
  sensitive: true,
  levels: {
    read: {
      scope: 'roles:read',
      label: 'Read',
      description: 'List roles and their permissions.',
      policies: [{ action: 'read', subject: 'Role' }],
    },
    write: {
      scope: 'roles:write',
      label: 'Edit',
      description: 'Create, edit and delete roles, and assign them to users.',
      policies: [
        { action: 'create', subject: 'Role' },
        { action: 'update', subject: 'Role' },
        { action: 'delete', subject: 'Role' },
      ],
    },
  },
};
