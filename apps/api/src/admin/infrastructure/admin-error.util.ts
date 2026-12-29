import { namedCatalogErrors } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import {
  type BetterAuthFailure,
  betterAuthInvoker,
} from '../../auth/infrastructure/better-auth.util';
import { AdminErrors } from '../domain/admin.errors';

/**
 * Better Auth's `ADMIN_ERROR_CODES` → this module's catalog. Same shape as
 * `organizations/infrastructure/organization-error.util.ts`: known codes are folded onto a
 * catalog entry, the `YOU_ARE_NOT_ALLOWED_TO_*` family collapses to one entry,
 * and anything unrecognised falls back to a status-derived entry so a future
 * Better Auth code still produces a documented problem.
 */
const BY_UPSTREAM_CODE: Readonly<Record<string, ErrorDefinition>> = {
  USER_ALREADY_EXISTS: AdminErrors.USER_ALREADY_EXISTS,
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: AdminErrors.USER_ALREADY_EXISTS,

  YOU_CANNOT_BAN_YOURSELF: AdminErrors.SELF_TARGET_FORBIDDEN,
  YOU_CANNOT_REMOVE_YOURSELF: AdminErrors.SELF_TARGET_FORBIDDEN,
  // About somebody else's account, unlike the two above.
  YOU_CANNOT_IMPERSONATE_ADMINS: AdminErrors.NOT_ALLOWED,

  SUPERADMIN_PROTECTED: AdminErrors.SUPERADMIN_PROTECTED,

  INVALID_ROLE_TYPE: AdminErrors.INVALID_ROLE,
  YOU_ARE_NOT_ALLOWED_TO_SET_NON_EXISTENT_VALUE: AdminErrors.INVALID_ROLE,

  BANNED_USER: AdminErrors.BANNED_USER,

  NO_DATA_TO_UPDATE: AdminErrors.REQUEST_REJECTED,
  PASSWORD_CANNOT_BE_UPDATED_VIA_UPDATE_USER: AdminErrors.REQUEST_REJECTED,

  FAILED_TO_CREATE_USER: AdminErrors.UPSTREAM_FAILED,
};

function fallbackFor(status: number): ErrorDefinition {
  if (status === 401 || status === 403) return AdminErrors.NOT_ALLOWED;
  if (status === 404) return AdminErrors.USER_NOT_FOUND;
  if (status === 409) return AdminErrors.USER_ALREADY_EXISTS;
  if (status >= 500) return AdminErrors.UPSTREAM_FAILED;
  return AdminErrors.REQUEST_REJECTED;
}

export function mapAdminError({ upstreamCode, status }: BetterAuthFailure): ErrorDefinition {
  if (upstreamCode) {
    const known = BY_UPSTREAM_CODE[upstreamCode];
    if (known) return known;
    if (upstreamCode.startsWith('YOU_ARE_NOT_ALLOWED_TO')) {
      return AdminErrors.NOT_ALLOWED;
    }
  }
  return fallbackFor(status);
}

const { classes, raise } = namedCatalogErrors('Admin', AdminErrors);

/**
 * One class per `AdminErrors` entry, built from the catalog so none can drift
 * from it or be missing: code that throws or catches an admin failure names it
 * (`instanceof AdminNotAllowedError`) instead of comparing codes. Each is an
 * `AppError` of its entry and nothing more, so the problem document a client
 * reads is the one a plain `AppError` of the entry renders.
 */
export const ADMIN_ERROR_CLASSES = classes;

export const AdminUserNotFoundError = ADMIN_ERROR_CLASSES.USER_NOT_FOUND;
export const AdminUserAlreadyExistsError = ADMIN_ERROR_CLASSES.USER_ALREADY_EXISTS;
export const AdminNotAllowedError = ADMIN_ERROR_CLASSES.NOT_ALLOWED;
export const AdminSelfTargetForbiddenError = ADMIN_ERROR_CLASSES.SELF_TARGET_FORBIDDEN;
export const AdminInvalidRoleError = ADMIN_ERROR_CLASSES.INVALID_ROLE;
export const AdminBannedUserError = ADMIN_ERROR_CLASSES.BANNED_USER;
export const AdminRequestRejectedError = ADMIN_ERROR_CLASSES.REQUEST_REJECTED;
export const AdminUpstreamFailedError = ADMIN_ERROR_CLASSES.UPSTREAM_FAILED;
export const AdminSessionNotFoundError = ADMIN_ERROR_CLASSES.SESSION_NOT_FOUND;
export const AdminSuperadminProtectedError = ADMIN_ERROR_CLASSES.SUPERADMIN_PROTECTED;

export const invokeAdminApi = betterAuthInvoker(mapAdminError, raise);
