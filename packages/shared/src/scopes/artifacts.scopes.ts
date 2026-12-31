import type { PermissionGroup } from './definition.js';

export const ARTIFACTS_GROUP: PermissionGroup = {
  resource: 'artifacts',
  label: 'Artifacts',
  description:
    'Pages the workspace’s bots built (reports, tables, write-ups), kept in the console’s Artifacts.',
  // An artifact is a bot's work, so it is held to the bots' rules: whoever
  // may read the bots may read what they published, and only whoever may
  // change the bots may share or delete it. A token can grant no more.
  levels: {
    read: {
      scope: 'artifacts:read',
      label: 'Read',
      description: 'List the workspace’s artifacts and read their pages',
      policies: [{ action: 'read', subject: 'Bot' }],
    },
    write: {
      scope: 'artifacts:write',
      label: 'Edit',
      description: 'Share artifacts by public link, stop sharing them, and delete them',
      policies: [{ action: 'update', subject: 'Bot' }],
    },
  },
};
