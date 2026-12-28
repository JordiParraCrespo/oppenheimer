import { AllExceptionsFilter, AppError } from '@oppenheimer/backend-core';
import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vitest';
import { ProfileErrors } from '../domain/profile.errors';
import { invokeProfileApi, mapProfileError } from '../infrastructure/profile-error.util';

describe('mapProfileError', () => {
  it('maps a wrong current password onto its own code', () => {
    expect(
      mapProfileError({
        upstreamCode: 'INVALID_EMAIL_OR_PASSWORD',
        status: 400,
      }),
    ).toBe(ProfileErrors.INCORRECT_PASSWORD);
    expect(mapProfileError({ upstreamCode: 'INVALID_PASSWORD', status: 400 })).toBe(
      ProfileErrors.INCORRECT_PASSWORD,
    );
  });

  it('maps password-policy failures apart from a wrong password', () => {
    expect(mapProfileError({ upstreamCode: 'PASSWORD_TOO_SHORT', status: 400 })).toBe(
      ProfileErrors.WEAK_PASSWORD,
    );
  });

  it('maps a missing session', () => {
    expect(mapProfileError({ upstreamCode: 'SESSION_NOT_FOUND', status: 404 })).toBe(
      ProfileErrors.SESSION_NOT_FOUND,
    );
  });

  it('treats a social-only account as a wrong password', () => {
    // There is no credential to verify. Saying so would confirm which accounts
    // sign in with a provider, so it answers exactly like a bad password.
    expect(
      mapProfileError({
        upstreamCode: 'CREDENTIAL_ACCOUNT_NOT_FOUND',
        status: 400,
      }),
    ).toBe(ProfileErrors.INCORRECT_PASSWORD);
  });

  it('is total: an unknown code still lands in the catalog', () => {
    expect(mapProfileError({ upstreamCode: 'SOMETHING_NEW', status: 404 })).toBe(
      ProfileErrors.NOT_FOUND,
    );
    expect(mapProfileError({ upstreamCode: 'SOMETHING_NEW', status: 400 })).toBe(
      ProfileErrors.INCORRECT_PASSWORD,
    );
    expect(mapProfileError({ upstreamCode: 'SOMETHING_NEW', status: 500 })).toBe(
      ProfileErrors.UPSTREAM_FAILURE,
    );
  });

  it('falls back on the status when there is no code at all', () => {
    expect(mapProfileError({ status: 401 })).toBe(ProfileErrors.INCORRECT_PASSWORD);
    expect(mapProfileError({ status: 502 })).toBe(ProfileErrors.UPSTREAM_FAILURE);
  });
});

/** The problem document the filter sends, at a fixed time. */
function problemOf(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  try {
    return new AllExceptionsFilter().toProblemDetails(exception, { instance: '/api/v1/profile' });
  } finally {
    vi.useRealTimers();
  }
}

/**
 * What a client reads, and what the log keeps, when Better Auth refuses: a code this
 * module knows, one it has never seen, and a failure that never reached Better Auth.
 */
describe('invokeProfileApi', () => {
  const raised = (failure: unknown) =>
    invokeProfileApi(() => Promise.reject(failure)).then(
      () => expect.unreachable('the call was refused'),
      (error: AppError) => error,
    );

  it('raises a known code as its entry, keeping the upstream code, message and cause', async () => {
    const upstream = new APIError('BAD_REQUEST', {
      code: 'INVALID_PASSWORD',
      message: 'Better Auth says so',
    });

    const error = await raised(upstream);

    expect(error).toBeInstanceOf(AppError);
    expect(error.cause).toBe(upstream);
    expect(problemOf(error)).toEqual({
      type: 'https://oppenheimer.dev/errors#profile_002',
      title: ProfileErrors.INCORRECT_PASSWORD.message,
      status: ProfileErrors.INCORRECT_PASSWORD.httpStatus,
      detail: 'Better Auth says so',
      instance: '/api/v1/profile',
      code: 'PROFILE_002',
      upstreamCode: 'INVALID_PASSWORD',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });

  it('raises a code it has never seen by its status, still naming it', async () => {
    const error = await raised(new APIError('NOT_FOUND', { code: 'SOME_FUTURE_CODE' }));

    expect(error.code).toBe(ProfileErrors.NOT_FOUND.code);
    expect(error.getStatus()).toBe(404);
    expect(error.extensions).toEqual({ upstreamCode: 'SOME_FUTURE_CODE' });
  });

  it('raises a transport failure as the upstream entry and tells the client no detail', async () => {
    const transport = new Error('connect ECONNREFUSED 10.0.0.1');

    const error = await raised(transport);

    expect(error.cause).toBe(transport);
    expect(error.extensions).toEqual({});
    expect(problemOf(error)).toEqual({
      type: 'https://oppenheimer.dev/errors#profile_008',
      title: ProfileErrors.UPSTREAM_FAILURE.message,
      status: 502,
      instance: '/api/v1/profile',
      code: 'PROFILE_008',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });
});
