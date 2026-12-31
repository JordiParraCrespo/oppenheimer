import type { PermissionDefinition } from '@oppenheimer/shared';
import { RoleEntity } from '../domain/role.entity';
import { Permission } from '../domain/value-objects/permission.value-object';
import { RoleAdminLockoutError } from './role-errors.factory';

/**
 * Replaces a role's permission set, unless that would take `manage all` from
 * a system role that has it: it is what keeps an admin able to undo any other
 * change, so losing it is refused (`ADMIN_LOCKOUT`) and the role is left as it
 * was. In `application/` because it throws a named error, which the domain may
 * not reach.
 */
export function replaceRolePermissions(
  role: RoleEntity,
  definitions: readonly PermissionDefinition[],
  now: Date,
): void {
  const permissions = definitions.map((definition) => Permission.fromDefinition(definition));
  if (role.isSystem && role.hasFullAccess() && !RoleEntity.grantsFullAccess(permissions)) {
    throw new RoleAdminLockoutError();
  }
  role.replacePermissions(permissions, now);
}
