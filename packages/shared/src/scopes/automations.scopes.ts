import type { PermissionGroup } from './definition.js';

export const AUTOMATIONS_GROUP: PermissionGroup = {
  resource: 'automations',
  label: 'Automations',
  description: 'Automations, their triggers, their runs and the run history.',
  levels: {
    read: {
      scope: 'automations:read',
      label: 'Read',
      description: 'List automations, read one, and read its runs and history.',
      policies: [{ action: 'read', subject: 'Automation' }],
    },
    write: {
      scope: 'automations:write',
      label: 'Edit',
      description:
        'Create, edit, pause, resume, duplicate and delete automations, and run one now.',
      // Run now starts a session as the automation's owner, which is the
      // same reach the session routes grant; it is `update Automation`
      // rather than a verb of its own for the reason `sessions:write` gives.
      policies: [
        { action: 'create', subject: 'Automation' },
        { action: 'update', subject: 'Automation' },
        { action: 'delete', subject: 'Automation' },
      ],
    },
  },
};
