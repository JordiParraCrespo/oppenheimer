import { listOf } from '../json/index.js';
import type { AppAbility } from '../permissions/index.js';
import { PERMISSION_GROUPS, SCOPES } from './catalog.js';
import {
  SCOPE_ACCESS_LEVELS,
  type Scope,
  type ScopeAccessLevel,
  type ScopeResource,
} from './definition.js';

const SCOPE_SET = new Set<string>(SCOPES);

function isScope(value: unknown): value is Scope {
  return typeof value === 'string' && SCOPE_SET.has(value);
}

/**
 * The scopes a stored grant still names, in its order. One the catalog no
 * longer has is dropped, and what is no list grants nothing: a grant is never
 * read as wider than it was written.
 */
export function knownScopes(stored: unknown): Scope[] {
  return listOf(stored).filter(isScope);
}

function parseScope(scope: Scope): {
  resource: ScopeResource;
  access: ScopeAccessLevel;
} {
  const [resource, access] = scope.split(':') as [ScopeResource, ScopeAccessLevel];
  return { resource, access };
}

/**
 * Expand a granted set to everything it implies: `write` on a resource always
 * implies `read` on it, so a token granted `users:write` can list users
 * without the screen having to tick both boxes.
 */
export function expandScopes(scopes: Iterable<Scope>): Set<Scope> {
  const expanded = new Set<Scope>();
  for (const scope of scopes) {
    expanded.add(scope);
    const { resource, access } = parseScope(scope);
    if (access === 'write') expanded.add(`${resource}:read`);
  }
  return expanded;
}

export function missingScopes(
  granted: Iterable<Scope>,
  required: readonly Scope[],
): readonly Scope[] {
  const expanded = expandScopes(granted);
  return required.filter((scope) => !expanded.has(scope));
}

/**
 * Partition arbitrary input (CLI flags, OAuth `scope` parameters, stored JSON)
 * into recognised scopes and rejects. Callers decide whether an unknown scope
 * is an error or is dropped — nothing is silently coerced.
 */
export function normalizeScopes(input: readonly unknown[]): {
  scopes: Scope[];
  unknown: string[];
} {
  const scopes: Scope[] = [];
  const unknown: string[] = [];
  const seen = new Set<string>();

  for (const value of input) {
    const candidate = typeof value === 'string' ? value.trim() : '';
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (isScope(candidate)) scopes.push(candidate);
    else unknown.push(candidate);
  }

  return { scopes: sortScopes(scopes), unknown };
}

/** Parse a space- or comma-separated scope string (OAuth style). */
export function parseScopeString(value: string | null | undefined): {
  scopes: Scope[];
  unknown: string[];
} {
  return normalizeScopes((value ?? '').split(/[\s,]+/));
}

/** Sort scopes into catalog order so stored and displayed lists are stable. */
export function sortScopes(scopes: readonly Scope[]): Scope[] {
  const order = new Map(SCOPES.map((scope, index) => [scope, index]));
  return [...scopes].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

/**
 * The scopes a principal is allowed to put on a credential they mint: a token
 * may never exceed its creator's own reach (`ScopeLevelDefinition.policies`
 * states the rule).
 */
export function grantableScopes(ability: AppAbility): Scope[] {
  const grantable: Scope[] = [];

  for (const group of PERMISSION_GROUPS) {
    for (const level of SCOPE_ACCESS_LEVELS) {
      const definition = group.levels[level];
      const allowed =
        definition.policies.length === 0 ||
        definition.policies.some((policy) => ability.can(policy.action, policy.subject));
      if (allowed) grantable.push(definition.scope);
    }
  }

  return grantable;
}

export function ungrantableScopes(ability: AppAbility, requested: readonly Scope[]): Scope[] {
  const grantable = new Set(grantableScopes(ability));
  return requested.filter((scope) => !grantable.has(scope));
}
