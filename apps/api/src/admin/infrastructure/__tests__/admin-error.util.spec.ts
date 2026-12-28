import { AllExceptionsFilter, AppError } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vitest';
import { httpContext } from '../../../__tests__/http-context.spec-support';
import { AdminErrors } from '../../domain/admin.errors';
import * as adminErrorUtil from '../admin-error.util';
import {
  ADMIN_ERROR_CLASSES,
  AdminBannedUserError,
  AdminInvalidRoleError,
  AdminNotAllowedError,
  AdminRequestRejectedError,
  AdminSelfTargetForbiddenError,
  AdminUpstreamFailedError,
  AdminUserAlreadyExistsError,
  AdminUserNotFoundError,
  invokeAdminApi,
  mapAdminError,
} from '../admin-error.util';

const map = (upstreamCode: string | undefined, status: number) =>
  mapAdminError({ upstreamCode, status });

describe('mapAdminError', () => {
  it('folds the codes a client branches on onto their catalog entry', () => {
    expect(map('USER_ALREADY_EXISTS', 409)).toBe(AdminErrors.USER_ALREADY_EXISTS);
    expect(map('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', 409)).toBe(AdminErrors.USER_ALREADY_EXISTS);
    expect(map('BANNED_USER', 403)).toBe(AdminErrors.BANNED_USER);
    expect(map('INVALID_ROLE_TYPE', 400)).toBe(AdminErrors.INVALID_ROLE);
  });

  it('separates "you may not" from "not to yourself"', () => {
    // Both are 403s, but only one is fixable by granting the caller a role.
    expect(map('YOU_ARE_NOT_ALLOWED_TO_BAN_USERS', 403)).toBe(AdminErrors.NOT_ALLOWED);
    expect(map('YOU_CANNOT_BAN_YOURSELF', 400)).toBe(AdminErrors.SELF_TARGET_FORBIDDEN);
    expect(map('YOU_CANNOT_REMOVE_YOURSELF', 400)).toBe(AdminErrors.SELF_TARGET_FORBIDDEN);
    // Another administrator is not oneself.
    expect(map('YOU_CANNOT_IMPERSONATE_ADMINS', 403)).toBe(AdminErrors.NOT_ALLOWED);
  });

  it('collapses the YOU_ARE_NOT_ALLOWED_TO_* family onto NOT_ALLOWED', () => {
    for (const code of [
      'YOU_ARE_NOT_ALLOWED_TO_LIST_USERS',
      'YOU_ARE_NOT_ALLOWED_TO_DELETE_USERS',
      'YOU_ARE_NOT_ALLOWED_TO_IMPERSONATE_USERS',
      'YOU_ARE_NOT_ALLOWED_TO_DO_SOMETHING_NEW',
    ]) {
      expect(map(code, 403)).toBe(AdminErrors.NOT_ALLOWED);
    }
  });

  it('keeps the more specific mapping for a code that also matches the prefix', () => {
    // Listed explicitly, so it must win over the YOU_ARE_NOT_ALLOWED_TO_ prefix.
    expect(map('YOU_ARE_NOT_ALLOWED_TO_SET_NON_EXISTENT_VALUE', 400)).toBe(
      AdminErrors.INVALID_ROLE,
    );
  });

  it('falls back to a status-derived entry for an unknown code', () => {
    expect(map('SOME_FUTURE_CODE', 404)).toBe(AdminErrors.USER_NOT_FOUND);
    expect(map('SOME_FUTURE_CODE', 403)).toBe(AdminErrors.NOT_ALLOWED);
    expect(map('SOME_FUTURE_CODE', 409)).toBe(AdminErrors.USER_ALREADY_EXISTS);
    expect(map('SOME_FUTURE_CODE', 400)).toBe(AdminErrors.REQUEST_REJECTED);
    expect(map(undefined, 500)).toBe(AdminErrors.UPSTREAM_FAILED);
  });

  it('never returns an entry outside the catalog', () => {
    const catalog: Set<ErrorDefinition> = new Set(Object.values(AdminErrors));
    for (const status of [400, 401, 403, 404, 409, 422, 500, 502, 503]) {
      expect(catalog.has(map(undefined, status))).toBe(true);
      expect(catalog.has(map('WHATEVER', status))).toBe(true);
    }
  });
});

/** What `AllExceptionsFilter` sends for an exception: the status and the problem document. */
function render(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ contentType: () => ({ json }) });
  const host = httpContext(
    { originalUrl: '/api/v1/admin/users' },
    { response: { status, setHeader: vi.fn() } },
  );
  new AllExceptionsFilter().catch(exception, host);
  vi.useRealTimers();
  return { status: status.mock.calls[0][0], problem: json.mock.calls[0][0] };
}

async function raised(fn: () => Promise<unknown>): Promise<AppError> {
  try {
    await invokeAdminApi(fn);
  } catch (err) {
    if (err instanceof AppError) return err;
    throw err;
  }
  throw new Error('invokeAdminApi did not throw');
}

describe('invokeAdminApi', () => {
  // A known Better Auth code, a prefix-family code and codes the mapper has
  // never seen each come out as the named class of the entry they fold onto.
  it.each([
    ['BANNED_USER', 'FORBIDDEN', AdminBannedUserError, AdminErrors.BANNED_USER],
    [
      'USER_ALREADY_EXISTS',
      'CONFLICT',
      AdminUserAlreadyExistsError,
      AdminErrors.USER_ALREADY_EXISTS,
    ],
    [
      'YOU_CANNOT_BAN_YOURSELF',
      'BAD_REQUEST',
      AdminSelfTargetForbiddenError,
      AdminErrors.SELF_TARGET_FORBIDDEN,
    ],
    ['INVALID_ROLE_TYPE', 'BAD_REQUEST', AdminInvalidRoleError, AdminErrors.INVALID_ROLE],
    [
      'YOU_ARE_NOT_ALLOWED_TO_BAN_USERS',
      'FORBIDDEN',
      AdminNotAllowedError,
      AdminErrors.NOT_ALLOWED,
    ],
    [
      'FAILED_TO_CREATE_USER',
      'INTERNAL_SERVER_ERROR',
      AdminUpstreamFailedError,
      AdminErrors.UPSTREAM_FAILED,
    ],
    ['SOME_FUTURE_CODE', 'NOT_FOUND', AdminUserNotFoundError, AdminErrors.USER_NOT_FOUND],
    [
      'SOME_FUTURE_CODE',
      'UNPROCESSABLE_ENTITY',
      AdminRequestRejectedError,
      AdminErrors.REQUEST_REJECTED,
    ],
  ] as const)('raises %s (%s) as its named class', async (code, status, Named, definition) => {
    const upstream = new APIError(status, { code, message: `Better Auth says ${code}` });

    const error = await raised(() => Promise.reject(upstream));

    expect(error).toBeInstanceOf(Named);
    expect(error).toBeInstanceOf(AppError);
    expect(error.name).toBe(Named.name);
    expect(error.code).toBe(definition.code);
    expect(error.getStatus()).toBe(definition.httpStatus);
    expect(error.title).toBe(definition.message);
    expect(error.detail).toBeUndefined();
    expect(error.upstreamMessage).toBe(`Better Auth says ${code}`);
    expect(error.extensions).toEqual({ upstreamCode: code });
    expect(error.cause).toBe(upstream);
  });

  it('raises a failure that is not an APIError as the upstream failure, keeping its cause', async () => {
    const transport = new Error('socket hang up');

    const error = await raised(() => Promise.reject(transport));

    expect(error).toBeInstanceOf(AdminUpstreamFailedError);
    expect(error.code).toBe(AdminErrors.UPSTREAM_FAILED.code);
    expect(error.detail).toBeUndefined();
    expect(error.extensions).toEqual({});
    expect(error.cause).toBe(transport);
  });

  it('answers what the call answered when it succeeds', async () => {
    await expect(invokeAdminApi(() => Promise.resolve({ success: true }))).resolves.toEqual({
      success: true,
    });
  });

  // The named class is for the code that throws and catches it; a client must
  // read the same problem document a plain AppError of the entry produced.
  it('renders the same problem document as a plain AppError of the entry', async () => {
    for (const [code, status] of [
      ['BANNED_USER', 'FORBIDDEN'],
      ['SOME_FUTURE_CODE', 'BAD_GATEWAY'],
    ] as const) {
      const upstream = new APIError(status, { code, message: `Better Auth says ${code}` });
      const named = await raised(() => Promise.reject(upstream));
      const plain = new AppError(
        mapAdminError({ upstreamCode: code, status: upstream.statusCode }),
        {
          extensions: { upstreamCode: code },
          cause: upstream,
        },
      );

      expect(render(named)).toEqual(render(plain));
    }
  });
});

describe('the named admin errors', () => {
  // HttpException copies the constructor's name onto each error, and every
  // class the factory builds is the same anonymous expression: without its own
  // name, each would log under one shared name rather than as the error it is.
  it('carry the name they are exported under, and catch only their own entry', () => {
    const exported = Object.entries(adminErrorUtil).filter(([name]) =>
      /^Admin\w+Error$/.test(name),
    );
    expect(exported.map(([, Named]) => Named).sort()).toEqual(
      Object.values(ADMIN_ERROR_CLASSES).sort(),
    );
    for (const [exportName, Named] of exported) {
      if (typeof Named !== 'function') throw new Error(`${exportName} is not a class`);
      const error = new (Named as typeof AdminNotAllowedError)();
      expect(Named.name).toBe(exportName);
      expect(error.name).toBe(exportName);
    }
    expect(new AdminNotAllowedError()).not.toBeInstanceOf(AdminUserNotFoundError);
  });

  it('give every catalog entry a class that raises exactly that entry', () => {
    expect(Object.keys(ADMIN_ERROR_CLASSES).sort()).toEqual(Object.keys(AdminErrors).sort());
    for (const [key, Named] of Object.entries(ADMIN_ERROR_CLASSES)) {
      const definition = AdminErrors[key as keyof typeof AdminErrors];
      const cause = new Error('underneath');
      const error = new Named({ detail: 'this time', extensions: { userId: 'u1' }, cause });

      expect(error.code).toBe(definition.code);
      expect(error.getStatus()).toBe(definition.httpStatus);
      expect(error.title).toBe(definition.message);
      expect(error.cause).toBe(cause);
      expect(render(error)).toEqual(
        render(new AppError(definition, { detail: 'this time', extensions: { userId: 'u1' } })),
      );
    }
  });
});
