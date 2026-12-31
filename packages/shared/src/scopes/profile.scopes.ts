import type { PermissionGroup } from './definition.js';

export const PROFILE_GROUP: PermissionGroup = {
  resource: 'profile',
  label: 'Profile',
  description: "The credential owner's own account.",
  levels: {
    read: {
      scope: 'profile:read',
      label: 'Read',
      description: "Read the owner's own profile.",
      policies: [],
    },
    write: {
      scope: 'profile:write',
      label: 'Edit',
      description: "Update the owner's own profile.",
      policies: [],
    },
  },
};

export const CLAUDE_APP_GROUP: PermissionGroup = {
  resource: 'claude-app',
  label: 'Claude app',
  description:
    "Whether the credential owner's hosts start Claude Code sessions with Remote Control, so they also open, and can be driven, in the Claude app.",
  // Turning it on lets the claude.ai account each host's `claude` is signed
  // in as drive every Claude Code session there. Apart from `hosts`, so a
  // credential that manages hosts never hands their sessions over.
  sensitive: true,
  levels: {
    read: {
      scope: 'claude-app:read',
      label: 'Read',
      description: 'Nothing on its own: the switch is read with the profile’s settings.',
      policies: [{ action: 'read', subject: 'Host' }],
    },
    write: {
      scope: 'claude-app:write',
      label: 'Edit',
      description: 'Turn Show sessions in the Claude app on or off for every host.',
      policies: [{ action: 'update', subject: 'Host' }],
    },
  },
};
