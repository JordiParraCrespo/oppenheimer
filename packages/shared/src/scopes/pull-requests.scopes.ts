import type { PermissionGroup } from './definition.js';

export const PULLS_GROUP: PermissionGroup = {
  resource: 'pulls',
  label: 'Pull requests',
  description:
    'The pull requests and issues of the workspace’s repositories: the queue, a pull request’s files and comments, issues, and analytics.',
  levels: {
    read: {
      scope: 'pulls:read',
      label: 'Read',
      description:
        'Read the queue, a pull request, its files and comments, issues, and the analytics, and list the owner’s own GitHub tokens (never their secrets).',
      policies: [{ action: 'read', subject: 'PullRequest' }],
    },
    write: {
      scope: 'pulls:write',
      label: 'Review',
      description:
        'Comment on, review and merge pull requests, and open and comment on issues, in the owner’s name, choose which repositories to watch, and add, check, pin and remove the owner’s own GitHub tokens.',
      policies: [{ action: 'update', subject: 'PullRequest' }],
    },
  },
};
