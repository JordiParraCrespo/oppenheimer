import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { RoleEntity } from '../domain/role.entity';

/**
 * Port for the user ↔ role assignment join. Kept separate from the role
 * aggregate repository because it manages a link table rather than an
 * aggregate of its own.
 *
 * The optional `organizationId` selects the scope of an operation. Reads that
 * pass one get the caller's global assignments **plus** the ones scoped to that
 * organization; reads that omit it get every assignment, which is what
 * management screens need. Writes default to the global scope.
 */
export interface UserRoleRepositoryPort {
  findRoleIdsForUser(userId: UserId, organizationId?: OrganizationId | null): Promise<string[]>;
  /**
   * The roles assigned in exactly `organizationId`, global assignments left
   * out even when the same role is also held globally: that scoped row is its
   * own grant (`replaceMembershipRole`).
   */
  findScopedRoleIds(userId: UserId, organizationId: OrganizationId): Promise<string[]>;
  findRolesForUser(userId: UserId, organizationId?: OrganizationId | null): Promise<RoleEntity[]>;
  /**
   * One page of the roles held globally and, when there is one, in
   * `organizationId`, by name, and how many there are in all.
   */
  findRolesPageForUser(
    userId: UserId,
    organizationId: OrganizationId | null,
    page: ListPageRequest,
  ): Promise<ListPage<RoleEntity>>;
  /**
   * Replace the user's role assignments **within one scope**. With `manager`
   * the write joins that transaction, for a caller whose unit of work spans
   * more than this table; without it the replacement is its own transaction.
   */
  setRolesForUser(
    userId: UserId,
    roleIds: string[],
    organizationId?: OrganizationId | null,
    manager?: EntityManager,
  ): Promise<void>;

  /**
   * Make `roleId` the membership role (`MEMBERSHIP_ROLES` in `@oppenheimer/shared`) the
   * user holds in exactly `organizationId`. In one transaction: the user's other
   * membership roles scoped there are removed, `roleId` is granted there and the
   * organization's role version is bumped. Nothing else is touched: not a custom role
   * assigned there (even one also held globally: the scoped row is its own grant), not a
   * global assignment, not another organization's.
   */
  replaceMembershipRole(
    userId: UserId,
    organizationId: OrganizationId,
    roleId: string,
  ): Promise<void>;

  /**
   * Grant one role, leaving every other assignment alone. Additive on purpose, unlike
   * `setRolesForUser`: sign-up hands a new account its default role through it, which
   * must not be able to revoke anything. Granting a role already held in that scope is a
   * no-op, so it is safe to repeat.
   *
   * `manager` enlists the grant in the caller's transaction, so the personal workspace
   * writes its organization, membership and this grant as one unit; omitted, the grant
   * runs in its own.
   */
  assignRoleToUser(
    userId: UserId,
    roleId: string,
    organizationId?: OrganizationId | null,
    manager?: EntityManager,
  ): Promise<void>;
}
