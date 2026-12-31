import type { PermissionGroup } from './definition.js';

export const CALENDAR_GROUP: PermissionGroup = {
  resource: 'calendar',
  label: 'Calendar',
  description: 'Plan’s calendar: the workspace’s own events and the Google Calendar layer.',
  levels: {
    read: {
      scope: 'calendar:read',
      label: 'Read',
      description: 'Read events, and the caller’s own Google Calendar for a range of days.',
      policies: [{ action: 'read', subject: 'Calendar' }],
    },
    write: {
      scope: 'calendar:write',
      label: 'Edit',
      description: 'Create, edit and delete events, and connect or disconnect Google Calendar.',
      policies: [
        { action: 'create', subject: 'Calendar' },
        { action: 'update', subject: 'Calendar' },
        { action: 'delete', subject: 'Calendar' },
      ],
    },
  },
};
