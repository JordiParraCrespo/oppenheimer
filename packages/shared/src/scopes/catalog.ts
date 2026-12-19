import type { Actions, Subjects } from '../permissions/index.js';

/**
 * Access levels a permission group can be granted at. `write` always implies
 * `read` (see `expandScopes`), mirroring the "Edit implies Read" convention
 * users already expect from provider consoles.
 */
export const SCOPE_ACCESS_LEVELS = ['read', 'write'] as const;
export type ScopeAccessLevel = (typeof SCOPE_ACCESS_LEVELS)[number];

/** The resources a credential can be scoped to: one per permission group. */
export const SCOPE_RESOURCES = [
  'profile',
  'users',
  'admin',
  'roles',
  'organizations',
  'members',
  'invitations',
  'workspaces',
  'tokens',
  'hosts',
  'host-desktops',
  'claude-app',
  'projects',
  'sessions',
  'cloud-chat',
  'automations',
  'bots',
  'tasks',
  'calendar',
  'subscriptions',
  'mail',
  'whatsapp',
  'telegram',
  'slack',
  'cloud-agents',
  'pulls',
  'repositories',
  'flags',
  'inbox',
  'inbox-reports',
  'artifacts',
] as const;
export type ScopeResource = (typeof SCOPE_RESOURCES)[number];

/** A single permission, e.g. `users:read`. */
export type Scope = `${ScopeResource}:${ScopeAccessLevel}`;

/** A CASL rule, in the same shape the `@CheckPolicies` route decorator takes. */
export interface ScopePolicy {
  action: Actions;
  subject: Subjects;
}

export interface ScopeLevelDefinition {
  scope: Scope;
  label: string;
  description: string;
  /**
   * CASL rules backing this level. A user may only grant the scope if their
   * own ability satisfies at least one of them — a token can never be minted
   * with more reach than its creator has. At request time the route's own
   * `@CheckPolicies` rule is still evaluated against the owner's live ability,
   * so revoking a role immediately narrows every token they issued.
   *
   * Empty means the level is not backed by a policy: it governs the caller's
   * own account, which every authenticated principal may access.
   */
  policies: readonly ScopePolicy[];
}

export interface PermissionGroup {
  resource: ScopeResource;
  label: string;
  description: string;
  /**
   * Marks groups that grant account-takeover-adjacent powers (impersonation,
   * password resets, minting further credentials). The OAuth consent screen
   * calls these out; nothing in the enforcement path treats them differently.
   */
  sensitive?: boolean;
  levels: Record<ScopeAccessLevel, ScopeLevelDefinition>;
}

/**
 * The permission catalog — the single source of truth for the API guard and
 * the catalog the API serves to the OAuth consent screen. A group here, with
 * its resource in `SCOPE_RESOURCES`, is all a resource needs to appear on both.
 */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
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
  },
  {
    resource: 'users',
    label: 'Users',
    description: 'The user directory.',
    levels: {
      read: {
        scope: 'users:read',
        label: 'Read',
        description: 'List and read user records.',
        policies: [{ action: 'read', subject: 'User' }],
      },
      write: {
        scope: 'users:write',
        label: 'Edit',
        description: 'Update and delete user records.',
        policies: [
          { action: 'create', subject: 'User' },
          { action: 'update', subject: 'User' },
          { action: 'delete', subject: 'User' },
        ],
      },
    },
  },
  {
    resource: 'admin',
    label: 'User administration',
    description:
      'Privileged account operations: bans, impersonation, password resets and session revocation.',
    sensitive: true,
    levels: {
      read: {
        scope: 'admin:read',
        label: 'Read',
        description: 'List users through the admin API and inspect their sessions.',
        policies: [{ action: 'manage', subject: 'User' }],
      },
      write: {
        scope: 'admin:write',
        label: 'Edit',
        description:
          'Ban, unban, impersonate, set passwords, assign global roles and revoke sessions.',
        policies: [{ action: 'manage', subject: 'User' }],
      },
    },
  },
  {
    resource: 'roles',
    label: 'Roles & permissions',
    description: 'Role definitions and the permissions attached to them.',
    sensitive: true,
    levels: {
      read: {
        scope: 'roles:read',
        label: 'Read',
        description: 'List roles and their permissions.',
        policies: [{ action: 'read', subject: 'Role' }],
      },
      write: {
        scope: 'roles:write',
        label: 'Edit',
        description: 'Create, edit and delete roles, and assign them to users.',
        policies: [
          { action: 'create', subject: 'Role' },
          { action: 'update', subject: 'Role' },
          { action: 'delete', subject: 'Role' },
        ],
      },
    },
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
    resource: 'tokens',
    label: 'API tokens',
    description: "The credential owner's own API tokens.",
    sensitive: true,
    levels: {
      read: {
        scope: 'tokens:read',
        label: 'Read',
        description: 'List the owner’s API tokens (never their secrets).',
        policies: [{ action: 'read', subject: 'ApiToken' }],
      },
      write: {
        scope: 'tokens:write',
        label: 'Edit',
        description: 'Mint and revoke API tokens on the owner’s behalf.',
        policies: [
          { action: 'create', subject: 'ApiToken' },
          { action: 'delete', subject: 'ApiToken' },
        ],
      },
    },
  },
  {
    resource: 'hosts',
    label: 'Hosts',
    description: 'The machines the credential owner has paired, and the tokens that pair them.',
    levels: {
      read: {
        scope: 'hosts:read',
        label: 'Read',
        description: 'List hosts, their capabilities and their pending pairing tokens.',
        policies: [{ action: 'read', subject: 'Host' }],
      },
      write: {
        scope: 'hosts:write',
        label: 'Edit',
        description: 'Mint and revoke pairing tokens, rename a host, and unpair one.',
        policies: [
          { action: 'create', subject: 'Host' },
          { action: 'update', subject: 'Host' },
          { action: 'delete', subject: 'Host' },
        ],
      },
    },
  },
  {
    resource: 'host-desktops',
    label: 'Host desktops',
    description:
      "The screens of the credential owner's hosts, live, where their owner shares them: watched, and clicked and typed into once in control.",
    // A screen and its mouse and keyboard are the machine. Apart from `hosts`,
    // so a credential that manages hosts never gains control of one, and no
    // grant made before desktops existed carries it.
    sensitive: true,
    levels: {
      read: {
        scope: 'host-desktops:read',
        label: 'Read',
        description:
          'Nothing on its own: a desktop is opened with Edit, since whoever watches one can take control.',
        policies: [{ action: 'read', subject: 'Host' }],
      },
      write: {
        scope: 'host-desktops:write',
        label: 'Edit',
        description: "Open a host's desktop, watch it, and take control of its mouse and keyboard.",
        policies: [{ action: 'update', subject: 'Host' }],
      },
    },
  },
  {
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
  },
  {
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
  },
  {
    resource: 'sessions',
    label: 'Sessions',
    description: 'Sessions, their checkouts, their event log, and opening a terminal on one.',
    levels: {
      read: {
        scope: 'sessions:read',
        label: 'Read',
        description: 'List sessions, read one, and read its event log.',
        policies: [{ action: 'read', subject: 'Session' }],
      },
      write: {
        scope: 'sessions:write',
        label: 'Edit',
        description:
          'Create, rename, stop, restart and close sessions, change their checkouts, and open a terminal.',
        // Opening a terminal is `update Session`, not a fourth verb. The model
        // is CRUD plus `manage`, and what keeps a read-only credential from
        // opening a PTY is that the attach route requires this level — not a
        // bespoke action that `KNOWN_ACTIONS` and the seed would both have to
        // learn.
        policies: [
          { action: 'create', subject: 'Session' },
          { action: 'update', subject: 'Session' },
          { action: 'delete', subject: 'Session' },
        ],
      },
    },
  },
  {
    resource: 'cloud-chat',
    label: 'Cloud session chat',
    description:
      'The chat of the workspace’s Claude Code cloud sessions: what the hooks in a cloud session send and collect, and nothing else of a session.',
    // A key that sits in a cloud environment's plain-text variables, so it
    // reaches only the two hook endpoints and the chat read: it cannot create,
    // stop or delete a session, or open a terminal, which `sessions:write`
    // can. Granting it takes the same rule as editing a session.
    levels: {
      read: {
        scope: 'cloud-chat:read',
        label: 'Read',
        description: 'Read a Claude Code cloud session’s chat and the replies typed to it.',
        policies: [{ action: 'read', subject: 'Session' }],
      },
      write: {
        scope: 'cloud-chat:write',
        label: 'Edit',
        description:
          'Send a Claude Code cloud session’s transcript, and collect the replies typed to its agent.',
        policies: [{ action: 'update', subject: 'Session' }],
      },
    },
  },
  {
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
  },
  {
    resource: 'bots',
    label: 'Bots',
    description: 'Bots: their profile, sidebar groups, soul and instructions, and memory.',
    levels: {
      read: {
        scope: 'bots:read',
        label: 'Read',
        description:
          'List bots and their groups, and read a bot, its documents with their revisions, and its memory.',
        policies: [{ action: 'read', subject: 'Bot' }],
      },
      write: {
        scope: 'bots:write',
        label: 'Edit',
        description:
          'Create, edit, regroup and delete bots and their groups, edit and revert their soul and instructions, and change what they remember.',
        policies: [
          { action: 'create', subject: 'Bot' },
          { action: 'update', subject: 'Bot' },
          { action: 'delete', subject: 'Bot' },
        ],
      },
    },
  },
  {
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
  },
  {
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
  },
  {
    resource: 'subscriptions',
    label: 'Subscriptions',
    description: 'The paid plans the workspace keeps, and what they cost.',
    levels: {
      read: {
        scope: 'subscriptions:read',
        label: 'Read',
        description: 'Read the plans, their prices and their renewals.',
        policies: [{ action: 'read', subject: 'Subscription' }],
      },
      write: {
        scope: 'subscriptions:write',
        label: 'Edit',
        description: 'Add, change and remove plans.',
        policies: [
          { action: 'create', subject: 'Subscription' },
          { action: 'update', subject: 'Subscription' },
          { action: 'delete', subject: 'Subscription' },
        ],
      },
    },
  },
  {
    resource: 'mail',
    label: 'Mail',
    description: 'The caller’s own Gmail accounts, as their bots work them.',
    levels: {
      read: {
        scope: 'mail:read',
        label: 'Read',
        description: 'List the caller’s own Gmail connections.',
        policies: [{ action: 'read', subject: 'Mail' }],
      },
      write: {
        scope: 'mail:write',
        label: 'Edit',
        description: 'Connect, rename and disconnect the caller’s own Gmail accounts.',
        policies: [
          { action: 'create', subject: 'Mail' },
          { action: 'update', subject: 'Mail' },
          { action: 'delete', subject: 'Mail' },
        ],
      },
    },
  },
  {
    resource: 'whatsapp',
    label: 'WhatsApp',
    description:
      'The numbers the caller linked as WhatsApp devices on their hosts, as their bots read and write in them.',
    levels: {
      read: {
        scope: 'whatsapp:read',
        label: 'Read',
        description: 'List the caller’s own linked numbers and read their chats.',
        policies: [{ action: 'read', subject: 'Whatsapp' }],
      },
      write: {
        scope: 'whatsapp:write',
        label: 'Edit',
        description: 'Link and unlink the caller’s own numbers, and send from them.',
        policies: [
          { action: 'create', subject: 'Whatsapp' },
          { action: 'update', subject: 'Whatsapp' },
          { action: 'delete', subject: 'Whatsapp' },
        ],
      },
    },
  },
  {
    resource: 'telegram',
    label: 'Telegram',
    description:
      'The Telegram bots the caller connected on their hosts, as their Oppenheimer bots read and write in them.',
    levels: {
      read: {
        scope: 'telegram:read',
        label: 'Read',
        description: 'List the caller’s own connected Telegram bots and read their chats.',
        policies: [{ action: 'read', subject: 'Telegram' }],
      },
      write: {
        scope: 'telegram:write',
        label: 'Edit',
        description:
          'Connect and disconnect the caller’s own Telegram bots, and send through them.',
        policies: [
          { action: 'create', subject: 'Telegram' },
          { action: 'update', subject: 'Telegram' },
          { action: 'delete', subject: 'Telegram' },
        ],
      },
    },
  },
  {
    resource: 'slack',
    label: 'Slack',
    description:
      'The Slack apps the caller connected for their bots, each answering in Slack as its bot.',
    levels: {
      read: {
        scope: 'slack:read',
        label: 'Read',
        description: 'List the caller’s own connected Slack apps.',
        policies: [{ action: 'read', subject: 'Slack' }],
      },
      write: {
        scope: 'slack:write',
        label: 'Edit',
        description: 'Connect and disconnect the caller’s own bots’ Slack apps.',
        policies: [
          { action: 'create', subject: 'Slack' },
          { action: 'update', subject: 'Slack' },
          { action: 'delete', subject: 'Slack' },
        ],
      },
    },
  },
  {
    resource: 'cloud-agents',
    label: 'Cloud agents',
    description:
      'Coding agents run in a vendor’s cloud (Cursor): launching and following them, and the caller’s own key for the vendor.',
    levels: {
      read: {
        scope: 'cloud-agents:read',
        label: 'Read',
        description:
          'Read the caller’s cloud agents, the vendors they connected, and those vendors’ models and repositories.',
        policies: [{ action: 'read', subject: 'CloudAgent' }],
      },
      write: {
        scope: 'cloud-agents:write',
        label: 'Edit',
        description:
          'Launch cloud agents, follow up on and stop them, and connect or disconnect a vendor key.',
        policies: [
          { action: 'create', subject: 'CloudAgent' },
          { action: 'update', subject: 'CloudAgent' },
          { action: 'delete', subject: 'CloudAgent' },
        ],
      },
    },
  },
  {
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
  },
  {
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
  },
  {
    resource: 'flags',
    label: 'Feature flags',
    description: 'Feature-flag targeting, kill switches and audience segments on this deployment.',
    sensitive: true,
    levels: {
      read: {
        scope: 'flags:read',
        label: 'Read',
        description: 'List flags, their targeting, segments and change history.',
        policies: [{ action: 'read', subject: 'FeatureFlag' }],
      },
      write: {
        scope: 'flags:write',
        label: 'Edit',
        description: 'Change targeting, pull kill switches and edit segments — for every user.',
        policies: [{ action: 'update', subject: 'FeatureFlag' }],
      },
    },
  },
  {
    resource: 'inbox',
    label: 'Inbox',
    description:
      "The credential owner's own Inbox marks: what they did to an item (done, low, snoozed, deleted).",
    // A person always has their own Inbox, like their own profile: no role
    // grants it, so no CASL rule backs it. The items it lists are read
    // through their own sources, under those sources' scopes.
    levels: {
      read: {
        scope: 'inbox:read',
        label: 'Read',
        description: "Read the owner's Inbox marks in the workspace.",
        policies: [],
      },
      write: {
        scope: 'inbox:write',
        label: 'Edit',
        description: "Mark, snooze and bring back the owner's Inbox items.",
        policies: [],
      },
    },
  },
  {
    resource: 'inbox-reports',
    label: 'Inbox reports',
    description:
      'Reports sent to the workspace’s Inbox: a problem with its pictures, and the answer the owner gives there.',
    // The key an unattended agent holds: it sends and reads reports and
    // reaches nothing else. Answering one is `inbox:write`, the owner's own
    // Inbox, so a key with only these two levels cannot answer what it asked.
    // Like `inbox`, no role grants it, so no CASL rule backs it.
    levels: {
      read: {
        scope: 'inbox-reports:read',
        label: 'Read',
        description: "Read reports sent to the Inbox, their pictures and the owner's answers",
        policies: [],
      },
      write: {
        scope: 'inbox-reports:write',
        label: 'Edit',
        description: "Send a report with pictures to the workspace's Inbox",
        policies: [],
      },
    },
  },
  {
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
  },
];

/** Every scope in the catalog, in display order. */
export const SCOPES: readonly Scope[] = PERMISSION_GROUPS.flatMap((group) =>
  SCOPE_ACCESS_LEVELS.map((level) => group.levels[level].scope),
);

/**
 * Granted to an OAuth client that asks for nothing specific. Deliberately the
 * narrowest useful grant: identify the user, nothing more.
 */
export const DEFAULT_OAUTH_SCOPES: readonly Scope[] = ['profile:read'];
