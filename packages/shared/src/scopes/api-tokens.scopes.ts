import type { PermissionGroup } from './definition.js';

export const TOKENS_GROUP: PermissionGroup = {
  resource: 'tokens',
  label: 'API tokens',
  description: "The credential owner's own API tokens.",
  sensitive: true,
  levels: {
    read: {
      scope: 'tokens:read',
      label: 'Read',
      description: 'List the owner’s API tokens (never their secrets).',
      policies: [{ action: 'read', subject: 'ApiToken' }],
    },
    write: {
      scope: 'tokens:write',
      label: 'Edit',
      description: 'Mint and revoke API tokens on the owner’s behalf.',
      policies: [
        { action: 'create', subject: 'ApiToken' },
        { action: 'delete', subject: 'ApiToken' },
      ],
    },
  },
};
