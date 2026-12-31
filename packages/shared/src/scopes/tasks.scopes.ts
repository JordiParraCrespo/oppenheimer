import type { PermissionGroup } from './definition.js';

export const TASKS_GROUP: PermissionGroup = {
  resource: 'tasks',
  label: 'Tasks',
  description: 'Plan: tasks, milestones, and the sessions a task started or links.',
  levels: {
    read: {
      scope: 'tasks:read',
      label: 'Read',
      description: 'Read the board, its tasks and milestones, and which sessions a task links.',
      policies: [{ action: 'read', subject: 'Task' }],
    },
    write: {
      scope: 'tasks:write',
      label: 'Edit',
      description:
        'Create, edit, move and delete tasks and milestones, link sessions, and start a session from a task.',
      // Starting a session from a task also asks `sessions:write` on the
      // route, so a tasks-only credential cannot reach a host.
      policies: [
        { action: 'create', subject: 'Task' },
        { action: 'update', subject: 'Task' },
        { action: 'delete', subject: 'Task' },
      ],
    },
  },
};
