/** The array answers as it always has, for readers older than the page served beside it. */
const LIST_DEBT =
  '; paged at the same path with /page, the array kept until no older reader is left';

/**
 * Known violations, waiting on a refactor. Each entry names one file, one
 * *kind* of breach, and the reason it is still owed: what the file holds that
 * is not mapping, or what the split is waiting for. An entry without a reason
 * is itself an error.
 *
 * Nothing else in these modules is excused, a new violation in them still
 * fails, and an entry that stops matching is itself an error: the list cannot
 * outlive the debt it describes. Adding an entry deserves the same scrutiny as
 * deleting a rule.
 */
export const LEDGER = [
  {
    path: 'apps/api/src/bots-chat/queries/find-workspace-bot-approvals/find-workspace-bot-approvals.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `pending cards are one per bot, but any other status is a history cut at WORKSPACE_BOT_APPROVALS_MAX and the older ones cannot be listed${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/bots-chat/modules/work/queries/find-workspace-bot-notices/find-workspace-bot-notices.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `one notice per bot, and a workspace's bots are not capped${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/inbox/queries/find-inbox-marks/find-inbox-marks.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `cut at the newest INBOX_MARKS_MAX (1,000); an older mark is reached only by key${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/admin/queries/list-user-sessions/list-user-sessions.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `every sign-in adds a session row, limited only by its expiry${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/api-tokens/queries/find-api-tokens/find-api-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      'active tokens are capped at 50 on write, but spent ones are cut at 50 (INACTIVE_TOKENS_LISTED) and the older ones cannot be listed' +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/bots/queries/find-bot-memory/find-bot-memory.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "a bot's own facts stop at 500, but the list adds the person facts of every bot the owner made, and bots are not capped" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/calendar/queries/find-calendar-events/find-calendar-events.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `the window is at most 62 days, but nothing caps the events in it${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/cloud-agents/queries/find-cloud-agent-repositories/find-cloud-agent-repositories.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "the vendor's repository list grows with the person's GitHub, and whether it caps its answer is unknown" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/feature-flags/queries/find-flag-segments/find-flag-segments.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `operators create segments with no cap${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/github/queries/find-github-token-reads/find-github-token-reads.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "the repositories of every token a person added, tokens uncapped, each token's list cut at 1,000" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/github/queries/find-github-tokens/find-github-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on the GitHub tokens a person adds${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/github/queries/find-installations/find-installations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on GitHub App installations per workspace${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/hosts/queries/find-hosts/find-hosts.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on paired hosts, and include=unpaired adds every unpaired one${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/hosts/queries/find-pairing-tokens/find-pairing-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      'the cap counts unspent tokens only; spent, expired and revoked ones are listed and never purged' +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/organizations/queries/list-my-invitations/list-my-invitations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `pending invitations from any number of organizations, and anyone can create one${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-my-workspaces/list-my-workspaces.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `the caller's teams across every organization they belong to${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-organization-invitations/list-organization-invitations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no invitationLimit is set, and Better Auth's default was not confirmed${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-organizations/list-organizations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `allowUserToCreateOrganization with no organizationLimit${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-workspaces/list-workspaces.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `teams are enabled with no maximumTeams${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/profile/queries/find-sessions/find-sessions.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `every unexpired session of the person, no cap${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/roles/queries/find-user-roles/find-user-roles.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `custom roles have no cap and an assignment has no maximum${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/slack/queries/find-slack-accounts/find-slack-accounts.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `one Slack account per bot, and bots are not capped${LIST_DEBT}`,
  },
];
