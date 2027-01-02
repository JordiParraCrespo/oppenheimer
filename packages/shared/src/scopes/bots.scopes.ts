import type { PermissionGroup } from './definition.js';

export const BOTS_GROUP: PermissionGroup = {
  resource: 'bots',
  label: 'Bots',
  description: 'Bots: their profile, sidebar groups, soul and instructions, and memory.',
  levels: {
    read: {
      scope: 'bots:read',
      label: 'Read',
      description:
        'List bots and their groups, and read a bot, its documents with their revisions, its memory and what it may do without asking.',
      policies: [{ action: 'read', subject: 'Bot' }],
    },
    write: {
      scope: 'bots:write',
      label: 'Edit',
      description:
        'Create, edit, regroup and delete bots and their groups, edit and revert their soul and instructions, change what they remember, and set what they may do without asking.',
      policies: [
        { action: 'create', subject: 'Bot' },
        { action: 'update', subject: 'Bot' },
        { action: 'delete', subject: 'Bot' },
      ],
    },
  },
};
