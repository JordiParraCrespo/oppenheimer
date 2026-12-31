import type { PermissionGroup } from './definition.js';

export const ADMIN_GROUP: PermissionGroup = {
  resource: 'admin',
  label: 'User administration',
  description:
    'Privileged account operations: bans, impersonation, password resets and session revocation.',
  sensitive: true,
  levels: {
    read: {
      scope: 'admin:read',
      label: 'Read',
      description: 'List users through the admin API and inspect their sessions.',
      policies: [{ action: 'manage', subject: 'User' }],
    },
    write: {
      scope: 'admin:write',
      label: 'Edit',
      description:
        'Ban, unban, impersonate, set passwords, assign global roles and revoke sessions.',
      policies: [{ action: 'manage', subject: 'User' }],
    },
  },
};
