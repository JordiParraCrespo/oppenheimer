import { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { AppError } from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpContext } from '../../__tests__/http-context.spec-support';
import {
  type AuthFailureLimiterFake,
  authFailureLimiterFake,
  type CredentialCutoffRepositoryFake,
  type CredentialOwnerFake,
  type CredentialResolverFake,
  type CredentialVerifierFake,
  credentialCutoffRepositoryFake,
  credentialOwnerFake,
  credentialResolverFake,
  credentialVerifierFake,
} from '../../auth/__tests__/auth-ports.spec-support';
import { CredentialResolverRegistry } from '../../auth/application/credential-resolver.registry';
import { CredentialScopeResolver } from '../../auth/application/credential-scope.resolver';
import type { ScopedRequest } from '../../auth/domain/scope-context.types';
import { CredentialThrottlerGuard } from '../guards/credential-throttler.guard';

const PASSED = { totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 };

/** The guard, with the steps Nest's own keeps `protected` callable one at a time. */
class SteppedGuard extends CredentialThrottlerGuard {
  constructor(readonly storage: ThrottlerStorage = { increment: vi.fn(async () => PASSED) }) {
    super({ throttlers: [] }, storage, new Reflector());
  }

  tracker(request: ScopedRequest): Promise<string> {
    return this.getTracker(request);
  }

  async handle(request: object): Promise<boolean> {
    // What Nest calls before the first request; the base guard's settings are read from it.
    await this.onModuleInit();
    return this.handleRequest({
      context: httpContext(request, { response: { header: vi.fn() } }),
      limit: 100,
      ttl: 60_000,
      throttler: { name: 'default', limit: 100, ttl: 60_000 },
      blockDuration: 0,
      getTracker: (req) => this.getTracker(req as ScopedRequest),
      generateKey: (_context, tracker, name) => `${name}:${tracker}`,
    });
  }

  refuse(timeToBlockExpire: number): Promise<void> {
    return this.throwThrottlingException(httpContext({}), {
      ttl: 60_000,
      limit: 100,
      key: 'default:ip:1.2.3.4',
      tracker: 'ip:1.2.3.4',
      totalHits: 101,
      timeToExpire: 30,
      isBlocked: true,
      timeToBlockExpire,
    });
  }
}

/**
 * The tracker decides which requests share a bucket, and getting it wrong is
 * invisible. The guard once read `request.scopeContext`, which `ApiAuthGuard` sets, but
 * Nest runs global guards first, so every caller behind one address silently shared an
 * IP bucket. The guard runs against the real kernel resolver here with every lookup
 * spied on: deriving the bucket must cost no database or identity-provider call.
 */
describe('CredentialThrottlerGuard', () => {
  let verifier: CredentialVerifierFake;
  let owners: CredentialOwnerFake;
  let registry: CredentialResolverRegistry;
  let failures: AuthFailureLimiterFake;
  let cutoffs: CredentialCutoffRepositoryFake;
  let apiTokens: CredentialResolverFake;
  let credentials: CredentialScopeResolver;
  let guard: SteppedGuard;

  const tracker = (request: ScopedRequest) => guard.tracker(request);

  beforeEach(() => {
    verifier = credentialVerifierFake({
      signedSessionCookie: async (headers) =>
        headers.cookie === 'better-auth.session_token=signed' ? 'session-token-value' : null,
    });
    owners = credentialOwnerFake();
    failures = authFailureLimiterFake({ retryAfter: async () => 0 });
    cutoffs = credentialCutoffRepositoryFake();
    registry = new CredentialResolverRegistry();
    apiTokens = credentialResolverFake({
      kind: 'api-token',
      recognises: (presented) => presented.startsWith('oppenheimer_pat_'),
    });
    registry.registerAll([apiTokens]);

    credentials = new CredentialScopeResolver(registry, verifier, owners, cutoffs, failures);
    guard = new SteppedGuard();
    // Property-injected in production; set directly here.
    Object.assign(guard, { credentials, failures });
  });

  const expectNoLookups = () => {
    expect(apiTokens.resolve).not.toHaveBeenCalled();
    expect(verifier.verifyOAuthGrant).not.toHaveBeenCalled();
    expect(verifier.verifySession).not.toHaveBeenCalled();
    expect(owners.findActiveOwner).not.toHaveBeenCalled();
    expect(owners.requireActiveOwner).not.toHaveBeenCalled();
    expect(cutoffs.findCutoff).not.toHaveBeenCalled();
  };

  it('keys a credential on whatever rateLimitKey returned, without looking it up', async () => {
    const rateLimitKey = vi.spyOn(credentials, 'rateLimitKey');
    const request = {
      ip: '1.2.3.4',
      headers: { authorization: 'Bearer oppenheimer_pat_secret123' },
    };

    const key = await tracker(request);

    expect(rateLimitKey).toHaveBeenCalledWith(request);
    expect(key).toBe(await rateLimitKey.mock.results[0]?.value);
    expectNoLookups();
  });

  it('gives one credential one bucket regardless of what the body claims', async () => {
    // The site is attacker-controlled body content. Including it in the key
    // would let a caller mint an unlimited number of buckets by rotating
    // hostnames and walk straight past the documented limit.
    const headers = { authorization: 'Bearer oppenheimer_pat_one' };

    const first = await tracker({ ip: '1.2.3.4', headers, body: { siteDomain: 'a.com' } });
    const second = await tracker({ ip: '1.2.3.4', headers, body: { siteDomain: 'b.com' } });

    expect(first).toBe(second);
  });

  // Breaks if whoever holds a session token gets the limit twice, once as the
  // cookie and once as the bearer.
  it('counts a session’s cookie and its token as a bearer in one bucket', async () => {
    const asCookie = await tracker({
      ip: '1.2.3.4',
      headers: { cookie: 'better-auth.session_token=signed' },
    });
    const asBearer = await tracker({
      ip: '5.6.7.8',
      headers: { authorization: 'Bearer session-token-value' },
    });
    expect(asCookie).toMatch(/^cred:/);
    expect(asBearer).toBe(asCookie);
  });

  it('falls back to the IP for an anonymous caller', async () => {
    expect(await tracker({ ip: '1.2.3.4', headers: {} })).toBe('ip:1.2.3.4');
  });

  it('prefers a resolved user when one is present, over the IP', async () => {
    expect(await tracker({ ip: '1.2.3.4', headers: {}, user: { id: 'user-3' } })).toBe(
      'user:user-3',
    );
  });

  describe('the auth-failure budget', () => {
    const handle = (request: object) => guard.handle(request);

    it('refuses a bearer from an address past its budget with RATE_001, before any lookup', async () => {
      failures.retryAfter.mockResolvedValue(45);
      const request = { ip: '6.6.6.6', headers: { authorization: 'Bearer made-up-string' } };

      const error = await handle(request).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('RATE_001');
      expect((error as AppError).extensions).toEqual({ retryAfter: 45 });
      expect(failures.retryAfter).toHaveBeenCalledWith(
        '6.6.6.6',
        expect.stringMatching(/^cred:[0-9a-f]{32}$/),
      );
      expect(guard.storage.increment).not.toHaveBeenCalled();
      expectNoLookups();
    });

    it('lets a bearer through to the ordinary limit while the address is within budget', async () => {
      await expect(
        handle({ ip: '6.6.6.6', headers: { authorization: 'Bearer oppenheimer_pat_ok' } }),
      ).resolves.toBe(true);
      expect(guard.storage.increment).toHaveBeenCalledTimes(1);
    });

    it('never holds a browser or an anonymous caller to it', async () => {
      failures.retryAfter.mockResolvedValue(45);

      await expect(handle({ ip: '6.6.6.6', headers: {} })).resolves.toBe(true);
      await expect(
        handle({ ip: '6.6.6.6', headers: { cookie: 'better-auth.session_token=signed' } }),
      ).resolves.toBe(true);
      expect(failures.retryAfter).not.toHaveBeenCalled();
    });
  });
});

describe('CredentialThrottlerGuard – a blocked request', () => {
  it('answers with the RATE_001 catalog error, not a codeless ThrottlerException', async () => {
    const error = await new SteppedGuard().refuse(42).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('RATE_001');
    expect((error as AppError).getStatus()).toBe(429);
    expect((error as AppError).extensions).toEqual({ retryAfter: 42 });
  });
});
