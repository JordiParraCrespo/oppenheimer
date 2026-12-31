import { Inject, Injectable, Logger } from '@nestjs/common';
import { type CacheKey, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { loggedStack, requestMemo } from '@oppenheimer/backend-core';
import {
  type AppAbility,
  defineAbilitiesFromPermissions,
  type OrganizationId,
  type PermissionDefinition,
  PLATFORM_ROLES,
  SYSTEM_ROLE_PERMISSIONS,
  type UserId,
} from '@oppenheimer/shared';
import type { AbilityPort } from '../../auth/application/ability.port';
import { type TenantRequest, tenantOrganizationIdOf } from '../../auth/domain/request-tenant.types';
import type {
  AuthzVersionRepositoryPort,
  AuthzVersions,
} from '../database/authz-version.repository.port';
import type { UserRoleRepositoryPort } from '../database/user-role.repository.port';
import { AUTHZ_VERSION_REPOSITORY, USER_ROLE_REPOSITORY } from '../roles.di-tokens';
import { GlobalRoleRegistry } from './global-role.registry';

/** Minimal shape of the authenticated principal the guard hands to the factory. */
export interface AuthenticatedUser {
  id?: UserId;
  /** Better Auth's `user.role`: platform role names, comma-separated. */
  role?: string;
  [key: string]: unknown;
}

/** The names in `user.role`. */
function platformRoleNames(role: string | undefined): string[] {
  return (role ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
}

/** `requestMemo` keys: the resolved role set, and the ability built from it. */
const ROLE_SET = Symbol('authz.roleSet');
const ABILITY = Symbol('authz.ability');

/** How long a cached role set lives. The versions make it correct; this only bounds memory. */
const ROLE_SET_TTL_SECONDS = 900;

/** The subset of the request object the factory reads and writes. */
export interface AbilityRequest extends TenantRequest {
  user?: AuthenticatedUser;
  session?: {
    activeTeamId?: string | null;
  } | null;
  ability?: AppAbility;
}

/** Request-scoped context used to interpolate resource-scoping conditions. */
export interface AbilityScope {
  /**
   * The organization the ability is built in: the caller's roles scoped to it
   * count, and the `${activeOrganizationId}` condition placeholder resolves to
   * it. For a request, its tenant.
   */
  organizationId?: OrganizationId | null;
  /** The caller's active workspace/team (from `session.activeTeamId`). */
  activeTeamId?: string | null;
}

/**
 * The roles a user holds in one organization and what they grant: the value a
 * request's ability is built from, and — for the `user_role` half — what the
 * Redis cache holds.
 */
interface RoleSet {
  /**
   * Ids of the `user_role`-assigned roles (global assignments plus those
   * scoped to the organization), for the access-scope resolver's
   * role-addressed grants.
   */
  roleIds: string[];
  permissions: PermissionDefinition[];
}

/**
 * Builds a CASL ability for an authenticated user from the union of every role
 * assigned to them: roles through the `user_role` join, then the Better Auth
 * `user.role` column (the global role of that name, then the seeded system-role
 * permissions). A superadmin's come from the `superadmin` role alone.
 *
 * Every resolution first reads three version counters in one query
 * (`AuthzVersionRepositoryPort`): the organization's `roleVersion`, the global role
 * catalog's and the user's own. Every writer that changes effective permissions bumps
 * one in its own transaction.
 *
 * - The `user_role` permissions are cached in Redis under a key carrying all three, so
 *   a write is a miss on the next request on every replica. The versions are read
 *   before the cache and any computation: a value computed after a concurrent write is
 *   harmlessly newer than its key, one computed before could claim to be current.
 * - The `user.role` platform roles come from `GlobalRoleRegistry` and are not in the
 *   cached value: `user.role` arrives fresh with every request, so Better Auth's
 *   `set-role` needs no invalidation.
 * - A Redis error falls back to the database, logged once per outage.
 *
 * Only the permission definitions are cached; the ability is interpolated per request
 * (`${user.id}`, `${activeOrganizationId}`) and does not serialize.
 */
@Injectable()
export class AbilityFactory implements AbilityPort {
  private readonly logger = new Logger('AbilityFactory');
  private cacheFailing = false;

  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoleRepository: UserRoleRepositoryPort,
    @Inject(AUTHZ_VERSION_REPOSITORY)
    private readonly versions: AuthzVersionRepositoryPort,
    private readonly globalRoles: GlobalRoleRegistry,
    private readonly cache: CacheService,
  ) {}

  /**
   * The caller's ability for this request, built in the request's tenant and memoized
   * per request: `PoliciesGuard` and `AccessScopeInterceptor` both ask, and concurrent
   * asks share one resolution. The organization comes from `request.tenant`
   * (write-once), never an argument the memo could not see. Handlers with no request
   * call {@link createForUser}, which shares the Redis cache.
   */
  forRequest(request: AbilityRequest): Promise<AppAbility> {
    return requestMemo(request, ABILITY, async () => {
      const { permissions } = await this.roleSetFor(request);
      const ability = this.build(permissions, request.user ?? {}, {
        organizationId: tenantOrganizationIdOf(request),
        activeTeamId: request.session?.activeTeamId ?? null,
      });
      request.ability = ability;
      return ability;
    });
  }

  /**
   * The ids of the roles the caller holds in the request's tenant (global
   * assignments plus those scoped to it) — the same read the ability came
   * from, so the access-scope resolver need not query `user_role` again.
   */
  async roleIdsForRequest(request: AbilityRequest): Promise<string[]> {
    return (await this.roleSetFor(request)).roleIds;
  }

  /**
   * The caller's effective permission definitions — the same union
   * {@link createForUser} builds an ability from, but returned raw so a client
   * can rebuild the ability itself (the web app gates its sidebar on this).
   */
  async permissionsForUser(
    user: AuthenticatedUser,
    scope: AbilityScope = {},
  ): Promise<PermissionDefinition[]> {
    return (await this.resolve(user, scope.organizationId ?? null)).permissions;
  }

  async createForUser(user: AuthenticatedUser, scope: AbilityScope = {}): Promise<AppAbility> {
    const { permissions } = await this.resolve(user, scope.organizationId ?? null);
    return this.build(permissions, user, scope);
  }

  private build(
    permissions: PermissionDefinition[],
    user: AuthenticatedUser,
    scope: AbilityScope,
  ): AppAbility {
    // `${activeOrganizationId}` keeps its name because role rows store it (the
    // `owner` role's seed in `InitialSchema`); what it resolves to is the
    // organization this ability is built in.
    return defineAbilitiesFromPermissions(permissions, {
      user,
      activeOrganizationId: scope.organizationId ?? null,
      activeTeamId: scope.activeTeamId ?? null,
    });
  }

  private roleSetFor(request: AbilityRequest): Promise<RoleSet> {
    return requestMemo(request, ROLE_SET, () =>
      this.resolve(request.user ?? {}, tenantOrganizationIdOf(request)),
    );
  }

  private async resolve(
    user: AuthenticatedUser,
    organizationId: OrganizationId | null,
  ): Promise<RoleSet> {
    // First, always: every read below is keyed on these.
    const versions = await this.versions.read(user.id ?? null, organizationId);

    const [assigned, platform] = await Promise.all([
      user.id
        ? this.assignedRoles(user.id, organizationId, versions)
        : Promise.resolve<RoleSet>({ roleIds: [], permissions: [] }),
      this.platformPermissions(user.role, versions.catalog),
    ]);

    // A deny in any role beats every allow, and an `admin` may edit the roles
    // everybody holds: counted here, one would take the API from every superadmin.
    const permissions = platformRoleNames(user.role).includes(PLATFORM_ROLES.SUPERADMIN)
      ? platform
      : [...assigned.permissions, ...platform];
    return { roleIds: assigned.roleIds, permissions };
  }

  /**
   * Roles assigned through the `user_role` join: global assignments plus those
   * scoped to the organization, so a role granted in one tenant has no effect
   * in another.
   */
  private async assignedRoles(
    userId: UserId,
    organizationId: OrganizationId | null,
    versions: AuthzVersions,
  ): Promise<RoleSet> {
    const key = cacheKey<RoleSet>(
      'authz:roles:v1',
      userId,
      organizationId ?? '-',
      versions.organization ?? '-',
      versions.catalog,
      versions.user,
    );

    // Not `CacheService.getOrSet`: it fails open silently, and this read must
    // see a Redis failure to warn once per outage and say when it recovered.
    // Its single-flight buys little here — the key is one caller's, and
    // `requestMemo` already shares the answer within a request.
    const cached = await this.cacheGet(key);
    if (cached) return cached;

    const roles = await this.userRoleRepository.findRolesForUser(userId, organizationId);
    const value: RoleSet = {
      roleIds: roles.map((role) => role.id as string),
      permissions: roles.flatMap((role) =>
        role.permissions.map((permission) => permission.toDefinition()),
      ),
    };
    await this.cacheSet(key, value);
    return value;
  }

  /**
   * Also honour the Better Auth `user.role` column. The admin plugin's
   * `set-role` writes this column, so unioning it here (not just as a
   * fallback) keeps admin-plugin promotions in sync with CASL: a user
   * promoted to `admin`/`superadmin` gains that role's permissions even
   * though their `user_role` join still holds the default `user` row.
   */
  private async platformPermissions(
    role: string | undefined,
    catalogVersion: string,
  ): Promise<PermissionDefinition[]> {
    if (!role) return [];

    // Each name resolves independently, so `user,admin` receives the same
    // permissions as a single `admin` role.
    const held = platformRoleNames(role);
    const names = held.includes(PLATFORM_ROLES.SUPERADMIN) ? [PLATFORM_ROLES.SUPERADMIN] : held;

    const permissions: PermissionDefinition[] = [];
    for (const name of names) {
      // Platform roles are global rows only — the registry holds nothing
      // else — so a tenant's role of the same name never stands in for them.
      const found = await this.globalRoles.permissionsOf(name, catalogVersion);
      permissions.push(...(found ?? SYSTEM_ROLE_PERMISSIONS[name] ?? []));
    }
    return permissions;
  }

  private async cacheGet(key: CacheKey<RoleSet>): Promise<RoleSet | undefined> {
    try {
      const value = await this.cache.get(key);
      this.cacheRecovered();
      return value;
    } catch (error) {
      this.cacheFailed(error);
      return undefined;
    }
  }

  private async cacheSet(key: CacheKey<RoleSet>, value: RoleSet): Promise<void> {
    try {
      await this.cache.set(key, value, ROLE_SET_TTL_SECONDS);
      this.cacheRecovered();
    } catch (error) {
      this.cacheFailed(error);
    }
  }

  /** Once per outage, not once per request; never with the key or the value. */
  private cacheFailed(error: unknown): void {
    if (this.cacheFailing) return;
    this.cacheFailing = true;
    this.logger.warn(
      { message: 'authz cache unavailable; resolving permissions from the database' },
      loggedStack(error),
    );
  }

  private cacheRecovered(): void {
    if (!this.cacheFailing) return;
    this.cacheFailing = false;
    this.logger.log({ message: 'authz cache recovered' });
  }
}
