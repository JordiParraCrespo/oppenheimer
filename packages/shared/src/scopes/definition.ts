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
