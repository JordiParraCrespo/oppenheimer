import type { PermissionGroup } from './definition.js';

export const FLAGS_GROUP: PermissionGroup = {
  resource: 'flags',
  label: 'Feature flags',
  description: 'Feature-flag targeting, kill switches and audience segments on this deployment.',
  sensitive: true,
  levels: {
    read: {
      scope: 'flags:read',
      label: 'Read',
      description: 'List flags, their targeting, segments and change history.',
      policies: [{ action: 'read', subject: 'FeatureFlag' }],
    },
    write: {
      scope: 'flags:write',
      label: 'Edit',
      description: 'Change targeting, pull kill switches and edit segments — for every user.',
      policies: [{ action: 'update', subject: 'FeatureFlag' }],
    },
  },
};
