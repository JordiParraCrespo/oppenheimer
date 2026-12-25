import { AllExceptionsFilter, AppError } from '@oppenheimer/backend-core';
import type { ErrorDefinition } from '@oppenheimer/backend-ddd';
import { APIError } from 'better-auth/api';
import { describe, expect, it, vi } from 'vitest';
import { OrganizationErrors } from '../../domain/organization.errors';
import { invokeOrganizationApi, mapOrganizationError } from '../organization-error.util';

const map = (upstreamCode: string | undefined, status: number) =>
  mapOrganizationError({ upstreamCode, status });

describe('mapOrganizationError', () => {
  it('folds the codes a client branches on onto their catalog entry', () => {
    expect(map('ORGANIZATION_NOT_FOUND', 404)).toBe(OrganizationErrors.NOT_FOUND);
    expect(map('ORGANIZATION_SLUG_ALREADY_TAKEN', 409)).toBe(OrganizationErrors.SLUG_TAKEN);
    expect(map('MEMBER_NOT_FOUND', 404)).toBe(OrganizationErrors.MEMBER_NOT_FOUND);
    expect(map('INVITATION_NOT_FOUND', 404)).toBe(OrganizationErrors.INVITATION_NOT_FOUND);
    expect(map('TEAM_NOT_FOUND', 404)).toBe(OrganizationErrors.TEAM_NOT_FOUND);
  });

  it('groups synonymous upstream codes onto one entry', () => {
    // Better Auth distinguishes these by the wording of the sentence, not by
    // anything a client would do differently.
    expect(map('ORGANIZATION_ALREADY_EXISTS', 409)).toBe(OrganizationErrors.SLUG_TAKEN);
    expect(map('USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION', 403)).toBe(
      OrganizationErrors.NOT_A_MEMBER,
    );
    expect(map('YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION', 403)).toBe(
      OrganizationErrors.NOT_A_MEMBER,
    );
    expect(map('YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER', 400)).toBe(
      OrganizationErrors.LAST_OWNER,
    );
    expect(map('YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER', 400)).toBe(
      OrganizationErrors.LAST_OWNER,
    );
  });

  it('collapses the whole YOU_ARE_NOT_ALLOWED_TO_* family onto one entry', () => {
    // There are ~25 of these and Better Auth adds more each release; matching
    // the prefix means a new verb still maps, instead of falling through.
    for (const code of [
      'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION',
      'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_ORGANIZATION',
      'YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION',
      'YOU_ARE_NOT_ALLOWED_TO_SOMETHING_INVENTED_NEXT_RELEASE',
    ]) {
      expect(map(code, 403)).toBe(OrganizationErrors.INSUFFICIENT_ROLE);
    }
  });

  it('maps every limit code onto LIMIT_REACHED', () => {
    for (const code of [
      'YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_ORGANIZATIONS',
      'YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS',
      'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED',
      'INVITATION_LIMIT_REACHED',
      'TEAM_MEMBER_LIMIT_REACHED',
    ]) {
      expect(map(code, 409)).toBe(OrganizationErrors.LIMIT_REACHED);
    }
  });

  it('falls back to a status-derived entry for an unknown code', () => {
    expect(map('SOME_FUTURE_CODE', 404)).toBe(OrganizationErrors.NOT_FOUND);
    expect(map('SOME_FUTURE_CODE', 403)).toBe(OrganizationErrors.INSUFFICIENT_ROLE);
    expect(map('SOME_FUTURE_CODE', 409)).toBe(OrganizationErrors.LIMIT_REACHED);
    expect(map('SOME_FUTURE_CODE', 400)).toBe(OrganizationErrors.REQUEST_REJECTED);
    expect(map('SOME_FUTURE_CODE', 503)).toBe(OrganizationErrors.UPSTREAM_FAILED);
  });

  it('falls back on status when there is no upstream code at all', () => {
    expect(map(undefined, 404)).toBe(OrganizationErrors.NOT_FOUND);
    expect(map(undefined, 500)).toBe(OrganizationErrors.UPSTREAM_FAILED);
  });

  it('never returns an entry outside the catalog', () => {
    const catalog: Set<ErrorDefinition> = new Set(Object.values(OrganizationErrors));
    for (const status of [400, 401, 403, 404, 409, 422, 500, 502, 503]) {
      expect(catalog.has(map(undefined, status))).toBe(true);
      expect(catalog.has(map('WHATEVER', status))).toBe(true);
    }
  });
});

/** The problem document the filter sends, at a fixed time. */
function problemOf(exception: unknown) {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  try {
    return new AllExceptionsFilter().toProblemDetails(exception, {
      instance: '/api/v1/organizations',
    });
  } finally {
    vi.useRealTimers();
  }
}

/**
 * What a client reads, and what the log keeps, when Better Auth refuses: a code this
 * module knows, one it has never seen, and a failure that never reached Better Auth.
 */
describe('invokeOrganizationApi', () => {
  const raised = (failure: unknown) =>
    invokeOrganizationApi(() => Promise.reject(failure)).then(
      () => expect.unreachable('the call was refused'),
      (error: AppError) => error,
    );

  it('raises a known code as its entry, keeping the upstream code, message and cause', async () => {
    const upstream = new APIError('CONFLICT', {
      code: 'ORGANIZATION_SLUG_ALREADY_TAKEN',
      message: 'Better Auth says so',
    });

    const error = await raised(upstream);

    expect(error).toBeInstanceOf(AppError);
    expect(error.cause).toBe(upstream);
    expect(problemOf(error)).toEqual({
      type: 'https://oppenheimer.dev/errors#org_002',
      title: OrganizationErrors.SLUG_TAKEN.message,
      status: OrganizationErrors.SLUG_TAKEN.httpStatus,
      detail: 'Better Auth says so',
      instance: '/api/v1/organizations',
      code: 'ORG_002',
      upstreamCode: 'ORGANIZATION_SLUG_ALREADY_TAKEN',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });

  it('raises a code it has never seen by its status, still naming it', async () => {
    const error = await raised(new APIError('NOT_FOUND', { code: 'SOME_FUTURE_CODE' }));

    expect(error.code).toBe(OrganizationErrors.NOT_FOUND.code);
    expect(error.getStatus()).toBe(404);
    expect(error.extensions).toEqual({ upstreamCode: 'SOME_FUTURE_CODE' });
  });

  it('raises a transport failure as the upstream entry and tells the client no detail', async () => {
    const transport = new Error('connect ECONNREFUSED 10.0.0.1');

    const error = await raised(transport);

    expect(error.cause).toBe(transport);
    expect(error.extensions).toEqual({});
    expect(problemOf(error)).toEqual({
      type: 'https://oppenheimer.dev/errors#org_016',
      title: OrganizationErrors.UPSTREAM_FAILED.message,
      status: 502,
      instance: '/api/v1/organizations',
      code: 'ORG_016',
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });
});
