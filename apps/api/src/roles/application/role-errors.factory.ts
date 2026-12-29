import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { RoleErrors } from '../domain/role.errors';

const { classes } = namedCatalogErrors('Role', RoleErrors);

/**
 * The named classes of the `RoleErrors` entries this module raises, each an `AppError` of
 * its entry and nothing more. Outside this module the same codes are a plain `AppError`,
 * so code that handles a failure it did not raise compares `error.code`.
 */
export const RoleNotFoundError = classes.NOT_FOUND;
export const RoleNameTakenError = classes.NAME_TAKEN;
export const RoleSystemRoleImmutableError = classes.SYSTEM_ROLE_IMMUTABLE;
export const RoleAdminLockoutError = classes.ADMIN_LOCKOUT;
export const RolePermissionNotGrantableError = classes.PERMISSION_NOT_GRANTABLE;
export const RoleCrossOrganizationRoleError = classes.CROSS_ORGANIZATION_ROLE;
export const RoleSystemRoleMissingError = classes.SYSTEM_ROLE_MISSING;
export const RoleOrganizationRequiredError = classes.ORGANIZATION_REQUIRED;
export const RoleSuperadminProtectedError = classes.SUPERADMIN_PROTECTED;
