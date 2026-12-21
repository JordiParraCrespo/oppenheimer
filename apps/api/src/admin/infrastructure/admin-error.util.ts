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

type AdminErrorKey = keyof typeof AdminErrors;
type AdminErrorClass = new (options?: AppErrorOptions) => AppError;

/** `USER_NOT_FOUND` → `AdminUserNotFoundError`: the name logs and `error.name` carry. */
function classNameOf(key: AdminErrorKey): string {
  const words = key.split('_').map((word) => word[0] + word.slice(1).toLowerCase());
  return `Admin${words.join('')}Error`;
}

function adminErrorClass(key: AdminErrorKey): AdminErrorClass {
  const definition = AdminErrors[key];
  const Named = class extends AppError {
    constructor(options?: AppErrorOptions) {
      super(definition, options);
    }
  };
  // Every class this builds would otherwise be called `Named`, and
  // `HttpException` copies the constructor's name onto every error it builds.
  Object.defineProperty(Named, 'name', { value: classNameOf(key) });
  return Named;
}

/**
 * One class per `AdminErrors` entry, built from the catalog so none can drift
 * from it or be missing: code that throws or catches an admin failure names it
 * (`instanceof AdminNotAllowedError`) instead of comparing codes. Each is an
 * `AppError` of its entry and nothing more, so the problem document a client
 * reads is the one a plain `AppError` of the entry renders.
 */
export const ADMIN_ERROR_CLASSES = Object.fromEntries(
  (Object.keys(AdminErrors) as AdminErrorKey[]).map((key) => [key, adminErrorClass(key)]),
) as Readonly<Record<AdminErrorKey, AdminErrorClass>>;

export const AdminUserNotFoundError = ADMIN_ERROR_CLASSES.USER_NOT_FOUND;
export const AdminUserAlreadyExistsError = ADMIN_ERROR_CLASSES.USER_ALREADY_EXISTS;
export const AdminNotAllowedError = ADMIN_ERROR_CLASSES.NOT_ALLOWED;
export const AdminSelfTargetForbiddenError = ADMIN_ERROR_CLASSES.SELF_TARGET_FORBIDDEN;
export const AdminInvalidRoleError = ADMIN_ERROR_CLASSES.INVALID_ROLE;
export const AdminBannedUserError = ADMIN_ERROR_CLASSES.BANNED_USER;
export const AdminRequestRejectedError = ADMIN_ERROR_CLASSES.REQUEST_REJECTED;
export const AdminUpstreamFailedError = ADMIN_ERROR_CLASSES.UPSTREAM_FAILED;
export const AdminSessionNotFoundError = ADMIN_ERROR_CLASSES.SESSION_NOT_FOUND;

const CLASS_BY_CODE: ReadonlyMap<string, AdminErrorClass> = new Map(
  (Object.keys(AdminErrors) as AdminErrorKey[]).map((key) => [
    AdminErrors[key].code,
    ADMIN_ERROR_CLASSES[key],
  ]),
);

/**
 * Every `AppErrorOptions` member, none optional: a member added to
 * `AppError` fails to compile here until the re-raise below carries it.
 */
type EveryAppErrorOption = { [K in keyof Required<AppErrorOptions>]: AppErrorOptions[K] };

/** The invoker's catalog `AppError`, raised again as its named class with everything it carried. */
function asNamedAdminError(err: unknown): unknown {
  if (!(err instanceof AppError)) return err;
  const Named = CLASS_BY_CODE.get(err.code);
  if (!Named) return err;
  const options: EveryAppErrorOption = {
    detail: err.detail,
    extensions: err.extensions,
    cause: err.cause,
    retryAfterSeconds: err.retryAfterSeconds,
  };
  return new Named(options);
}

const invokeCatalogApi = betterAuthInvoker(mapAdminError);

export async function invokeAdminApi<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await invokeCatalogApi(fn);
  } catch (err) {
    throw asNamedAdminError(err);
  }
}
