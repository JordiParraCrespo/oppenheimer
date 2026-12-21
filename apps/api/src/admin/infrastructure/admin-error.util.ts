import { AppError, type AppErrorOptions } from '@oppenheimer/backend-core';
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
  YOU_CANNOT_IMPERSONATE_ADMINS: AdminErrors.SELF_TARGET_FORBIDDEN,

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

// One class per `AdminErrors` entry, so code that throws or catches an admin
// failure names it (`instanceof AdminNotAllowedError`) instead of comparing
// codes. Each is an `AppError` of its entry and nothing more: the catalog stays
// the one place a code, a message and a status are defined, and the problem
// document a client reads is the one a plain `AppError` of the entry renders.

export class AdminUserNotFoundError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.USER_NOT_FOUND, options);
  }
}

export class AdminUserAlreadyExistsError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.USER_ALREADY_EXISTS, options);
  }
}

export class AdminNotAllowedError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.NOT_ALLOWED, options);
  }
}

export class AdminSelfTargetForbiddenError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.SELF_TARGET_FORBIDDEN, options);
  }
}

export class AdminInvalidRoleError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.INVALID_ROLE, options);
  }
}

export class AdminBannedUserError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.BANNED_USER, options);
  }
}

export class AdminRequestRejectedError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.REQUEST_REJECTED, options);
  }
}

export class AdminUpstreamFailedError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.UPSTREAM_FAILED, options);
  }
}

export class AdminSessionNotFoundError extends AppError {
  constructor(options?: AppErrorOptions) {
    super(AdminErrors.SESSION_NOT_FOUND, options);
  }
}

type AdminErrorClass = new (options?: AppErrorOptions) => AppError;

/** Every catalog entry's class; the type fails to compile when an entry has none. */
export const ADMIN_ERROR_CLASSES: Readonly<Record<keyof typeof AdminErrors, AdminErrorClass>> = {
  USER_NOT_FOUND: AdminUserNotFoundError,
  USER_ALREADY_EXISTS: AdminUserAlreadyExistsError,
  NOT_ALLOWED: AdminNotAllowedError,
  SELF_TARGET_FORBIDDEN: AdminSelfTargetForbiddenError,
  INVALID_ROLE: AdminInvalidRoleError,
  BANNED_USER: AdminBannedUserError,
  REQUEST_REJECTED: AdminRequestRejectedError,
  UPSTREAM_FAILED: AdminUpstreamFailedError,
  SESSION_NOT_FOUND: AdminSessionNotFoundError,
};

const CLASS_BY_CODE: ReadonlyMap<string, AdminErrorClass> = new Map(
  (Object.keys(ADMIN_ERROR_CLASSES) as (keyof typeof AdminErrors)[]).map((key) => [
    AdminErrors[key].code,
    ADMIN_ERROR_CLASSES[key],
  ]),
);

/** The invoker's catalog `AppError`, raised again as its named class with everything it carried. */
function asNamedAdminError(err: unknown): unknown {
  if (!(err instanceof AppError)) return err;
  const Named = CLASS_BY_CODE.get(err.code);
  if (!Named) return err;
  return new Named({
    detail: err.detail,
    extensions: err.extensions,
    cause: err.cause,
    retryAfterSeconds: err.retryAfterSeconds,
  });
}

const invokeCatalogApi = betterAuthInvoker(mapAdminError);

export async function invokeAdminApi<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await invokeCatalogApi(fn);
  } catch (err) {
    throw asNamedAdminError(err);
  }
}
