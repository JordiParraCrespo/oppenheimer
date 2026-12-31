import type { PermissionGroup } from './definition.js';

export const ORGANIZATIONS_GROUP: PermissionGroup = {
  resource: 'organizations',
  label: 'Organizations',
  description: 'Organizations the credential owner belongs to.',
  levels: {
    read: {
      scope: 'organizations:read',
      label: 'Read',
      description: 'List and read organizations.',
      policies: [{ action: 'read', subject: 'Organization' }],
    },
    write: {
      scope: 'organizations:write',
      label: 'Edit',
      description: 'Create, update and delete organizations.',
      policies: [
        { action: 'create', subject: 'Organization' },
        { action: 'update', subject: 'Organization' },
        { action: 'delete', subject: 'Organization' },
      ],
    },
  },
};

export const MEMBERS_GROUP: PermissionGroup = {
  resource: 'members',
  label: 'Members',
  description: 'Organization membership and member roles.',
  levels: {
    read: {
      scope: 'members:read',
      label: 'Read',
      description: 'List organization members.',
      policies: [{ action: 'read', subject: 'Member' }],
    },
    write: {
      scope: 'members:write',
      label: 'Edit',
      description: 'Add members, change their organization role and remove them.',
      policies: [
        { action: 'create', subject: 'Member' },
        { action: 'update', subject: 'Member' },
        { action: 'delete', subject: 'Member' },
      ],
    },
  },
};

export const INVITATIONS_GROUP: PermissionGroup = {
  resource: 'invitations',
  label: 'Invitations',
  description: 'Pending organization invitations.',
  levels: {
    read: {
      scope: 'invitations:read',
      label: 'Read',
      description: 'List pending invitations.',
      policies: [{ action: 'read', subject: 'Invitation' }],
    },
    write: {
      scope: 'invitations:write',
      label: 'Edit',
      description: 'Send, accept, reject and cancel invitations.',
      policies: [
        { action: 'create', subject: 'Invitation' },
        { action: 'update', subject: 'Invitation' },
      ],
    },
  },
};

export const WORKSPACES_GROUP: PermissionGroup = {
  resource: 'workspaces',
  label: 'Workspaces',
  description: 'Workspaces (teams) inside an organization.',
  levels: {
    read: {
      scope: 'workspaces:read',
      label: 'Read',
      description: 'List and read workspaces and their members.',
      policies: [{ action: 'read', subject: 'Workspace' }],
    },
    write: {
      scope: 'workspaces:write',
      label: 'Edit',
      description: 'Create, update and delete workspaces and manage their members.',
      policies: [
        { action: 'create', subject: 'Workspace' },
        { action: 'update', subject: 'Workspace' },
        { action: 'delete', subject: 'Workspace' },
      ],
    },
  },
};
