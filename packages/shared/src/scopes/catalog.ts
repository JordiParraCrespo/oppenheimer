import { ADMIN_GROUP } from './admin.scopes.js';
import { TOKENS_GROUP } from './api-tokens.scopes.js';
import { ARTIFACTS_GROUP } from './artifacts.scopes.js';
import { AUTOMATIONS_GROUP } from './automations.scopes.js';
import { BOTS_GROUP } from './bots.scopes.js';
import { CALENDAR_GROUP } from './calendar.scopes.js';
import { CLOUD_AGENTS_GROUP } from './cloud-agents.scopes.js';
import { type PermissionGroup, SCOPE_ACCESS_LEVELS, type Scope } from './definition.js';
import { FLAGS_GROUP } from './feature-flags.scopes.js';
import { REPOSITORIES_GROUP } from './github.scopes.js';
import { HOST_DESKTOPS_GROUP, HOSTS_GROUP } from './hosts.scopes.js';
import { INBOX_GROUP, INBOX_REPORTS_GROUP } from './inbox.scopes.js';
import { MAIL_GROUP } from './mail.scopes.js';
import {
  INVITATIONS_GROUP,
  MEMBERS_GROUP,
  ORGANIZATIONS_GROUP,
  WORKSPACES_GROUP,
} from './organizations.scopes.js';
import { CLAUDE_APP_GROUP, PROFILE_GROUP } from './profile.scopes.js';
import { PROJECTS_GROUP } from './projects.scopes.js';
import { PULLS_GROUP } from './pull-requests.scopes.js';
import { ROLES_GROUP } from './roles.scopes.js';
import { CLOUD_CHAT_GROUP, SESSIONS_GROUP } from './sessions.scopes.js';
import { SLACK_GROUP } from './slack.scopes.js';
import { TASKS_GROUP } from './tasks.scopes.js';
import { TELEGRAM_GROUP } from './telegram.scopes.js';
import { USERS_GROUP } from './users.scopes.js';
import { WHATSAPP_GROUP } from './whatsapp.scopes.js';

/**
 * The permission catalog — the single source of truth for the API guard and
 * the catalog the API serves to the OAuth consent screen, in the order it is
 * shown. Each group is in the file of the API module whose routes ask for it.
 * One listed here, with its resource in `SCOPE_RESOURCES`, is all a resource
 * needs to appear on both.
 */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  PROFILE_GROUP,
  USERS_GROUP,
  ADMIN_GROUP,
  ROLES_GROUP,
  ORGANIZATIONS_GROUP,
  MEMBERS_GROUP,
  INVITATIONS_GROUP,
  WORKSPACES_GROUP,
  TOKENS_GROUP,
  HOSTS_GROUP,
  HOST_DESKTOPS_GROUP,
  CLAUDE_APP_GROUP,
  PROJECTS_GROUP,
  SESSIONS_GROUP,
  CLOUD_CHAT_GROUP,
  AUTOMATIONS_GROUP,
  BOTS_GROUP,
  TASKS_GROUP,
  CALENDAR_GROUP,
  MAIL_GROUP,
  WHATSAPP_GROUP,
  TELEGRAM_GROUP,
  SLACK_GROUP,
  CLOUD_AGENTS_GROUP,
  PULLS_GROUP,
  REPOSITORIES_GROUP,
  FLAGS_GROUP,
  INBOX_GROUP,
  INBOX_REPORTS_GROUP,
  ARTIFACTS_GROUP,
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
