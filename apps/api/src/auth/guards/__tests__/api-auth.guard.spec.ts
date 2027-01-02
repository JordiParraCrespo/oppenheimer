import { Reflector } from '@nestjs/core';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { toResourceScope } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { httpContext } from '../../../__tests__/http-context.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  type CredentialScopeFake,
  credentialScopeFake,
  type DelegatedSessionFake,
  delegatedSessionFake,
  requestTenantFake,
} from '../../__tests__/auth-ports.spec-support';
import { UsesBetterAuthSession } from '../../decorators/uses-better-auth-session.decorator';
import { AuthErrors } from '../../domain/auth.errors';
import type { ScopeContext } from '../../domain/scope-context.types';
import type { VerifiedSession } from '../../infrastructure/credential-verifier.port';
import { ApiAuthGuard } from '../api-auth.guard';
import { OptionalApiAuthGuard } from '../optional-api-auth.guard';

const NOW = new Date('2027-01-01T12:00:00.000Z');

class PlainController {
  handle() {}
}

@UsesBetterAuthSession()
class FacadeController {
  handle() {}
}

function contextFor(
  request: object,
  controller: typeof PlainController | typeof FacadeController = PlainController,
) {
  return httpContext(request, { controller, handler: controller.prototype.handle });
}

function sessionFor(user: Record<string, unknown>): VerifiedSession {
  return {
    session: { id: 'session-1', userId: testId('user-1'), activeOrganizationId: 'org-1' },
    user: {
      id: testId('user-1'),
      email: 'someone@example.com',
      isActive: true,
      banned: false,
      banExpires: null,
      ...user,
    },
  };
}

/** A request that carries no credential and no session until a test says so. */
const noCredentials = () =>
  credentialScopeFake({ resolve: async () => null, resolveSession: async () => null });

const noTenant = () => requestTenantFake({ stamp: () => ({ organizationId: null }) });

const apiToken: ScopeContext = {
  kind: 'api-token',
  credentialId: 'token-1',
  userId: testId('user-1'),
  owner: {
    id: testId('user-1'),
    email: 'someone@example.com',
    firstName: 'Some',
    lastName: 'One',
    role: 'user',
    isActive: true,
    emailVerified: true,
  },
  scopes: ['organizations:read'],
  resourceScope: toResourceScope([testId('org-1')]),
  expiresAt: null,
  issuedAt: new Date(0),
  mintingBounds: { expiresAt: null, ipAllowlist: null },
  prefix: 'oppenheimer_pat_abc',
};

describe('ApiAuthGuard, session path', () => {
  let credentials: CredentialScopeFake;
  let guard: ApiAuthGuard;
  let request: Record<string, unknown>;

  beforeEach(() => {
    credentials = noCredentials();
    guard = new ApiAuthGuard(
      credentials,
      delegatedSessionFake(),
      noTenant(),
      new Reflector(),
      new FakeClock(Time.fromDate(NOW)),
    );
    request = { headers: { cookie: 'session=abc' } };
  });

  it('admits a session whose account may act', async () => {
    credentials.resolveSession.mockResolvedValue(sessionFor({}));

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toMatchObject({ id: 'user-1' });
    expect(request.session).toMatchObject({ activeOrganizationId: 'org-1' });
  });

  it('asks for the session once, through the per-request resolution', async () => {
    credentials.resolveSession.mockResolvedValue(sessionFor({}));

    await guard.canActivate(contextFor(request));

    expect(credentials.resolveSession).toHaveBeenCalledTimes(1);
    expect(credentials.resolveSession).toHaveBeenCalledWith(request);
  });

  it('refuses a missing session with AUTH_001', async () => {
    await expect(guard.canActivate(contextFor(request))).rejects.toMatchObject({
      code: AuthErrors.UNAUTHENTICATED.code,
    });
  });

  it.each([
    ['a deactivated account', { isActive: false }],
    ['a ban with no expiry', { banned: true, banExpires: null }],
    [
      'a ban that has not expired',
      { banned: true, banExpires: Time.fromDate(NOW).add(Duration.minutes(1)).toDate() },
    ],
  ])('refuses the session of %s exactly as it refuses no session', async (_label, user) => {
    // Regression: the session path never looked at the account's standing.
    const missing = await guard.canActivate(contextFor({ headers: {} })).catch((e) => e);

    credentials.resolveSession.mockResolvedValue(sessionFor(user));
    const refused = await guard.canActivate(contextFor(request)).catch((e) => e);

    expect(refused).toBeInstanceOf(AppError);
    expect(refused.code).toBe(AuthErrors.UNAUTHENTICATED.code);
    // Nothing in the response tells the caller the account is banned.
    expect(refused.detail).toBe(missing.detail);
    expect(request.user).toBeNull();
    expect(request.session).toBeNull();
  });

  it('admits a session whose ban has expired, before the plugin lifts it', async () => {
    credentials.resolveSession.mockResolvedValue(
      sessionFor({
        banned: true,
        banExpires: Time.fromDate(NOW).subtract(Duration.minutes(1)).toDate(),
      }),
    );

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request.user).toMatchObject({ id: 'user-1' });
  });
});

describe('ApiAuthGuard, scoped credential', () => {
  let credentials: CredentialScopeFake;
  let delegatedSessions: DelegatedSessionFake;
  let guard: ApiAuthGuard;
  let request: { headers: Record<string, string>; [key: string]: unknown };

  beforeEach(() => {
    credentials = noCredentials();
    credentials.resolve.mockResolvedValue(apiToken);
    delegatedSessions = delegatedSessionFake({
      resolveSessionToken: async () => 'delegated-token',
    });
    guard = new ApiAuthGuard(
      credentials,
      delegatedSessions,
      noTenant(),
      new Reflector(),
      new FakeClock(Time.fromDate(NOW)),
    );
    request = { headers: { authorization: 'Bearer oppenheimer_pat_abc' } };
  });

  it('mints no delegated session on a route that never calls Better Auth', async () => {
    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);

    expect(delegatedSessions.resolveSessionToken).not.toHaveBeenCalled();
    expect(request.headers.authorization).toBe('Bearer oppenheimer_pat_abc');
    expect(request.user).toMatchObject({ id: 'user-1' });
    expect(request.session).toEqual({ activeOrganizationId: 'org-1', activeTeamId: null });
    expect(credentials.resolveSession).not.toHaveBeenCalled();
  });

  it('presents a delegated session on a route marked @UsesBetterAuthSession()', async () => {
    await expect(guard.canActivate(contextFor(request, FacadeController))).resolves.toBe(true);

    expect(delegatedSessions.resolveSessionToken).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: 'token-1',
        userId: 'user-1',
        activeOrganizationId: 'org-1',
      }),
    );
    expect(request.headers.authorization).toBe('Bearer delegated-token');
  });

  // Breaks if Better Auth reads the cookie or the bearer beside the credential
  // and acts as whoever that session belongs to.
  it.each([
    ['delegated-token', 'Bearer delegated-token'],
    [null, undefined],
  ])(
    'hands Better Auth no other session beside the credential (delegated session: %s)',
    async (sessionToken, authorization) => {
      delegatedSessions.resolveSessionToken.mockResolvedValue(sessionToken);
      request.headers = {
        'x-api-key': 'oppenheimer_pat_abc',
        authorization: 'Bearer someone-else',
        cookie: 'session=someone-else',
      };
      await expect(guard.canActivate(contextFor(request, FacadeController))).resolves.toBe(true);
      expect(request.headers).not.toHaveProperty('cookie');
      expect(request.headers.authorization).toBe(authorization);
    },
  );
});

describe('OptionalApiAuthGuard, session path', () => {
  it('treats a banned account as an anonymous caller', async () => {
    const credentials = noCredentials();
    credentials.resolveSession.mockResolvedValue(sessionFor({ banned: true, banExpires: null }));
    const guard = new OptionalApiAuthGuard(
      credentials,
      delegatedSessionFake(),
      noTenant(),
      new Reflector(),
      new FakeClock(Time.fromDate(NOW)),
    );
    const request: Record<string, unknown> = { headers: { cookie: 'session=abc' } };

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(request).toMatchObject({ user: null, session: null, scopeContext: null });
  });
});
