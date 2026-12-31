import type { PermissionGroup } from './definition.js';

export const PROJECTS_GROUP: PermissionGroup = {
  resource: 'projects',
  label: 'Projects',
  description: 'The bodies of work sessions belong to.',
  levels: {
    read: {
      scope: 'projects:read',
      label: 'Read',
      description: 'List and read projects.',
      policies: [{ action: 'read', subject: 'Project' }],
    },
    write: {
      scope: 'projects:write',
      label: 'Edit',
      description: 'Rename a project and archive one. The slug is immutable.',
      policies: [
        { action: 'create', subject: 'Project' },
        { action: 'update', subject: 'Project' },
        { action: 'delete', subject: 'Project' },
      ],
    },
  },
};
