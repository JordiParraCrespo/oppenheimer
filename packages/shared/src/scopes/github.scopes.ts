import type { PermissionGroup } from './definition.js';

export const REPOSITORIES_GROUP: PermissionGroup = {
  resource: 'repositories',
  label: 'Repositories',
  description: 'GitHub App installations and the repositories they grant access to.',
  // The scope keeps the name a token holder thinks in — they are granting
  // access to repositories — but every level is backed by `Installation`
  // policies alone: there is no `Repository` subject (`KNOWN_SUBJECTS` says
  // why).
  levels: {
    read: {
      scope: 'repositories:read',
      label: 'Read',
      description:
        'List connected installations, and the repositories and branches they cover — answered live by GitHub, never from a mirror.',
      policies: [{ action: 'read', subject: 'Installation' }],
    },
    write: {
      scope: 'repositories:write',
      label: 'Edit',
      description: 'Connect a GitHub App installation to the workspace, and disconnect one.',
      // One level for both halves, until a second caller wants only one.
      policies: [
        { action: 'create', subject: 'Installation' },
        { action: 'delete', subject: 'Installation' },
      ],
    },
  },
};
