import { isDeepStrictEqual } from 'node:util';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  canAccessRow,
  describePermission,
  ungrantablePermissions,
} from '@oppenheimer/backend-authz';
import { type PermissionDefinition, PLATFORM_ROLES } from '@oppenheimer/shared';
import { isSuperadmin } from '../../auth/domain/superadmin-protection.policy';
import type { RoleEntity } from '../domain/role.entity';
import { Permission } from '../domain/value-objects/permission.value-object';
import { AbilityFactory } from './ability.factory';
import {
  RoleCrossOrganizationRoleError,
  RolePermissionNotGrantableError,
  RoleSuperadminProtectedError,
} from './role-errors.factory';

export interface RoleActor {
  id: string;
  role?: string;
  organizationId?: string | null;
}

/** Who asked for a role write, off its command; none for an internal caller (a seed, a backfill). */
export function roleActorOf(command: {
  readonly actorId?: string;
  readonly actorRole?: string;
  readonly organizationId?: string | null;
}): RoleActor | undefined {
  if (!command.actorId) return undefined;
  return {
    id: command.actorId,
    role: command.actorRole,
    organizationId: command.organizationId,
  };
}

/**
 * Enforces that a role write never grants more than its author holds.
 *
 * `grantableScopes` already stops a credential exceeding its creator; this is
 * the same invariant on the other escalation path. Without it, `update Role`
 * is effectively `manage all`: an org admin could write themselves a role that
 * outranks them and assign it in the same session.
 */
@Injectable()
export class RoleGrantPolicy {
  constructor(
    private readonly abilityFactory: AbilityFactory,
    private readonly config: ConfigService,
  ) {}

  async assertGrantable(
    actor: RoleActor | undefined,
    permissions: readonly PermissionDefinition[],
  ): Promise<void> {
    if (permissions.length === 0) return;

    // No actor means an internal caller (a seed, a migration backfill) rather
    // than a request. Those are trusted by construction — they are the code
    // that defines the system roles in the first place.
    if (!actor) return;

    const user = { id: actor.id, role: actor.role };
    const organizationId = actor.organizationId ?? null;
    const ability = await this.abilityFactory.createForUser(user, { organizationId });

    // Containment compares the request's conditions with the actor's rules, so
    // its `${...}` placeholders must resolve exactly as they did when
    // `createForUser` built the ability: same principal, same organization, no
    // active team.
    const ungrantable = ungrantablePermissions(ability, permissions, {
      user,
      activeOrganizationId: organizationId,
      activeTeamId: null,
    });
    if (ungrantable.length === 0) return;

    // A type-level `can` is true when the actor holds the action on the
    // subject anywhere, which is the case of holding it only under narrower
    // conditions than the request asks for.
    const lacking = ungrantable.filter((rule) => !ability.can(rule.action, rule.subject));
    const narrower = ungrantable.filter((rule) => ability.can(rule.action, rule.subject));
    const detail = [
      lacking.length > 0 ? `You do not hold: ${lacking.map(describePermission).join(', ')}` : '',
      narrower.length > 0
        ? `You hold only narrower conditions than: ${narrower.map(describePermission).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('. ');

    throw new RolePermissionNotGrantableError({
      detail,
      extensions: { ungrantable },
    });
  }

  /**
   * Whether the actor may write this role row, not just "a Role". `@CheckPolicies` is
   * type-level, and a role lookup scoped to the active organization returns the global
   * roles alongside the tenant's. The tenant `owner`'s `manage Role` is conditioned on
   * `organizationId = ${activeOrganizationId}`, which a global role (`null`) does not
   * match; without this check an organization owner could rewrite the default `user`
   * role for every tenant. A platform admin's `manage all` matches any row, so what
   * keeps an `admin` from a superadmin is asked separately, of the new `permissions`
   * when the write replaces them.
   */
  async assertCanModify(
    actor: RoleActor | undefined,
    role: RoleEntity,
    permissions: readonly PermissionDefinition[] = [],
  ): Promise<void> {
    if (!actor) return;

    const ability = await this.abilityFactory.createForUser(
      { id: actor.id, role: actor.role },
      { organizationId: actor.organizationId ?? null },
    );

    const row = { id: role.id, organizationId: role.organizationId };
    if (canAccessRow(ability, 'update', 'Role', row)) {
      this.assertSparesSuperadmins(actor, role, permissions);
      return;
    }

    throw new RoleCrossOrganizationRoleError({
      detail: role.isGlobal()
        ? 'Global roles are managed by the platform, not from within an organization.'
        : 'That role belongs to another organization.',
    });
  }

  /**
   * Only a superadmin edits the `superadmin` role, or adds a deny to any global
   * one. A deny beats every allow and superadmins hold `user` and `owner` like
   * everybody else, so one `cannot manage all` there takes the API from all of
   * them, the route that would undo it included. A deny the role already had
   * may be sent back with the rest of the set.
   */
  private assertSparesSuperadmins(
    actor: RoleActor,
    role: RoleEntity,
    permissions: readonly PermissionDefinition[],
  ): void {
    if (!role.isGlobal()) return;
    if (isSuperadmin(actor, this.config.getOrThrow<string[]>('admin.superadminIds'))) return;

    const existing = role.permissions.map((permission) => permission.toDefinition());
    const addsDeny = permissions
      .filter((rule) => rule.inverted)
      .map((rule) => Permission.fromDefinition(rule).toDefinition())
      .some((deny) => !existing.some((rule) => isDeepStrictEqual(rule, deny)));
    if (role.name === PLATFORM_ROLES.SUPERADMIN || addsDeny) {
      throw new RoleSuperadminProtectedError();
    }
  }

  /**
   * Whether the actor may create a **global** role: one with no organization,
   * which every tenant's ability reads. That is platform-wide reach, so it
   * takes `manage all` in the platform scope (no active organization), not the
   * tenant `owner`'s conditioned `manage Role`. No actor is an internal caller
   * (a seed, a test fixture), trusted as `assertGrantable` trusts it.
   */
  async assertCanCreateGlobal(actor: RoleActor | undefined): Promise<void> {
    if (!actor) return;

    const ability = await this.abilityFactory.createForUser(
      { id: actor.id, role: actor.role },
      { organizationId: null },
    );
    if (ability.can('manage', 'all')) return;

    throw new RolePermissionNotGrantableError({
      detail: 'Creating a global role takes "manage all" on the platform.',
    });
  }
}
