import { namedErrorClass } from '@oppenheimer/backend-core';
import { RoleErrors } from '../domain/role.errors';

const roleErrorClass = (key: keyof typeof RoleErrors) =>
  namedErrorClass('Role', key, RoleErrors[key]);

/**
 * The named classes of the `RoleErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const RoleNotFoundError = roleErrorClass('NOT_FOUND');
export const RoleNameTakenError = roleErrorClass('NAME_TAKEN');
export const RoleSystemRoleImmutableError = roleErrorClass('SYSTEM_ROLE_IMMUTABLE');
export const RoleAdminLockoutError = roleErrorClass('ADMIN_LOCKOUT');
export const RolePermissionNotGrantableError = roleErrorClass('PERMISSION_NOT_GRANTABLE');
export const RoleCrossOrganizationRoleError = roleErrorClass('CROSS_ORGANIZATION_ROLE');
export const RoleSystemRoleMissingError = roleErrorClass('SYSTEM_ROLE_MISSING');
export const RoleOrganizationRequiredError = roleErrorClass('ORGANIZATION_REQUIRED');
