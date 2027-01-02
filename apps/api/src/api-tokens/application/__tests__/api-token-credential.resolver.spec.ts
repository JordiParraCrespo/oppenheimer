import { Logger } from '@nestjs/common';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { toResourceScope } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { credentialOwnerFake } from '../../../auth/__tests__/auth-ports.spec-support';
import type { CredentialOwnerPort } from '../../../auth/application/credential-owner.port';
import { AuthErrors } from '../../../auth/domain/auth.errors';
import type { CredentialOwner, ScopedRequest } from '../../../auth/domain/scope-context.types';
import {
  apiTokenRepositoryFake,
  organizationMembershipReaderFake,
} from '../../__tests__/api-tokens-ports.spec-support';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';
import type { OrganizationMembershipReaderPort } from '../../database/organization-membership.repository.port';
import { ApiTokenEntity } from '../../domain/api-token.entity';
import { hashApiTokenSecret } from '../../domain/api-token-secret.factory';
import { ApiTokenCredentialResolver } from '../api-token-credential.resolver';

const owner: CredentialOwner = {
  id: testId('user-1'),
  email: 'owner@example.com',
  firstName: 'Owner',
  lastName: 'Example',
  role: 'user',
  isActive: true,
  emailVerified: true,
};

const NOW = Time.fromDate(new Date('2026-03-03T10:00:00Z'));

const request = (ip = '203.0.113.7') => ({ headers: {}, ip }) as ScopedRequest;

describe('ApiTokenCredentialResolver', () => {
  let apiTokens: ApiTokenRepositoryPort;
  let owners: CredentialOwnerPort;
  let memberships: OrganizationMembershipReaderPort;
  let clock: FakeClock;
  let resolver: ApiTokenCredentialResolver;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    apiTokens = apiTokenRepositoryFake({
      touchLastUsedAt: vi.fn().mockResolvedValue(undefined),
    });
    owners = credentialOwnerFake({
      requireActiveOwner: vi.fn().mockResolvedValue(owner),
    });
    memberships = organizationMembershipReaderFake({
      findOrganizationIdsForUser: vi.fn().mockResolvedValue(['org-1']),
    });
    clock = new FakeClock(NOW);
    resolver = new ApiTokenCredentialResolver(apiTokens, owners, memberships, clock);
  });

  const stored = (
    overrides: Partial<Parameters<typeof ApiTokenEntity.issue>[0]> = {},
    lastUsedAt: Date | null = null,
  ) => {
    const issued = ApiTokenEntity.issue({
      userId: owner.id,
      name: 'CI deploy',
      scopes: ['users:read'],
      now: NOW.toDate(),
      ...overrides,
    });
    // Rehydrated the way the repository loads it, so a prior use can be set.
    const { id, createdAt, updatedAt, ...props } = issued.token.getProps();
    const token = ApiTokenEntity.create({
      id,
      createdAt,
      updatedAt,
      props: { ...props, lastUsedAt },
    });
    vi.mocked(apiTokens.findOneByHash).mockResolvedValue(Some(token));
    return { token, secret: issued.secret };
  };

  it('claims the secrets this module mints, and nothing else', () => {
    const { secret } = ApiTokenEntity.issue({
      userId: owner.id,
      name: 'CI',
      scopes: ['users:read'],
      now: NOW.toDate(),
    });

    expect(resolver.recognises(secret)).toBe(true);
    expect(resolver.recognises('oauth-access-token')).toBe(false);
    expect(resolver.kind).toBe('api-token');
  });

  it('resolves a live token by the digest of the presented secret', async () => {
    const { token, secret } = stored({ organizationIds: [testId('org-1')] });

    const scope = await resolver.resolve(secret, request());

    expect(apiTokens.findOneByHash).toHaveBeenCalledWith(hashApiTokenSecret(secret));
    expect(scope).toMatchObject({
      kind: 'api-token',
      credentialId: token.id,
      userId: owner.id,
      owner,
      scopes: ['users:read'],
      prefix: token.prefix,
    });
    expect(scope.resourceScope).toEqual(toResourceScope([testId('org-1')]));
  });

  // Regression: a token minted with a short-lived or address-bound token
  // outlived it or worked from anywhere.
  it('bounds a token minted with this one by its own expiry and allowlist', async () => {
    const { token, secret } = stored({ expiresInDays: 7, ipAllowlist: ['203.0.113.0/24'] });

    const scope = await resolver.resolve(secret, request('203.0.113.7'));

    expect(scope.mintingBounds).toEqual({
      expiresAt: token.expiresAt,
      ipAllowlist: ['203.0.113.0/24'],
    });
    expect(token.expiresAt).toBeInstanceOf(Date);
  });

  it('records the usage without letting a failed stamp fail the request', async () => {
    const { token, secret } = stored();
    vi.mocked(apiTokens.touchLastUsedAt).mockRejectedValue(new Error('write failed'));

    await expect(resolver.resolve(secret, request())).resolves.toMatchObject({
      credentialId: token.id,
    });
    expect(apiTokens.touchLastUsedAt).toHaveBeenCalledWith(token.id, NOW.toDate());
  });

  describe('lastUsedAt', () => {
    // Regression: every request wrote the row, ten row versions a second for a
    // token polled ten times a second.
    it.each([
      ['skips the stamp when the token was used moments ago', Duration.seconds(10), 0],
      ['stamps a token last used more than a minute ago', Duration.minutes(2), 1],
      ['stamps a token never used before', null, 1],
    ] as const)('%s', async (_label, usedAgo, stamps) => {
      const { token, secret } = stored(
        {},
        usedAgo === null ? null : NOW.subtract(usedAgo).toDate(),
      );

      await resolver.resolve(secret, request());

      expect(apiTokens.touchLastUsedAt).toHaveBeenCalledTimes(stamps);
      for (const call of vi.mocked(apiTokens.touchLastUsedAt).mock.calls) {
        expect(call).toEqual([token.id, NOW.toDate()]);
      }
    });
  });

  it('refuses an unknown digest with the opaque credential error', async () => {
    vi.mocked(apiTokens.findOneByHash).mockResolvedValue(None);

    await expect(resolver.resolve('oppenheimer_pat_unknown', request())).rejects.toMatchObject({
      code: 'TOKEN_003',
    });
  });

  it('refuses a revoked token with the same error as an unknown one', async () => {
    const { token, secret } = stored();
    token.revoke(NOW.toDate());

    await expect(resolver.resolve(secret, request())).rejects.toMatchObject({ code: 'TOKEN_003' });
  });

  it('refuses an expired token with the same error as an unknown one', async () => {
    const { secret } = stored({ expiresInDays: 1 });
    clock.advance(Duration.days(1));

    await expect(resolver.resolve(secret, request())).rejects.toMatchObject({ code: 'TOKEN_003' });
  });

  it('names the reason when the address is outside the token’s allowlist', async () => {
    const { secret } = stored({ ipAllowlist: ['198.51.100.0/24'] });

    await expect(resolver.resolve(secret, request('203.0.113.7'))).rejects.toMatchObject({
      code: 'TOKEN_004',
    });
  });

  it('falls back to the socket address when the request has no ip', async () => {
    const { secret } = stored({ ipAllowlist: ['198.51.100.7'] });
    const fromSocket = { headers: {}, socket: { remoteAddress: '198.51.100.7' } } as ScopedRequest;

    await expect(resolver.resolve(secret, fromSocket)).resolves.toMatchObject({
      kind: 'api-token',
    });
  });

  // The backstop behind revoking a removed member's pinned tokens: until the
  // outbox delivers that revocation, the token must not keep acting in an
  // organization its owner has left.
  it('refuses a pinned token once its owner is no longer a member of its organization', async () => {
    const { secret } = stored({ organizationIds: [testId('org-1'), testId('org-2')] });
    vi.mocked(memberships.findOrganizationIdsForUser).mockResolvedValue([
      testId('org-2'),
      testId('org-3'),
    ]);

    await expect(resolver.resolve(secret, request())).rejects.toMatchObject({ code: 'TOKEN_003' });
    expect(memberships.findOrganizationIdsForUser).toHaveBeenCalledWith(owner.id);
  });

  it('stamps the use with the instant the token was judged at, however long the reads take', async () => {
    const { token, secret } = stored({ organizationIds: [testId('org-1')] });
    vi.mocked(memberships.findOrganizationIdsForUser).mockImplementation(async () => {
      clock.advance(Duration.minutes(1));
      return [testId('org-1')];
    });

    await resolver.resolve(secret, request());

    expect(apiTokens.touchLastUsedAt).toHaveBeenCalledWith(token.id, NOW.toDate());
  });

  it('reads no memberships for a token that follows its owner’s', async () => {
    const { secret } = stored();

    await resolver.resolve(secret, request());

    expect(memberships.findOrganizationIdsForUser).not.toHaveBeenCalled();
  });

  it('refuses a token whose owner can no longer act', async () => {
    const { secret } = stored();
    vi.mocked(owners.requireActiveOwner).mockRejectedValue(
      new AppError(AuthErrors.INVALID_CREDENTIAL),
    );

    await expect(resolver.resolve(secret, request())).rejects.toMatchObject({ code: 'TOKEN_003' });
    expect(owners.requireActiveOwner).toHaveBeenCalledWith(owner.id);
  });

  it('warns once by the token’s id when its use is not recorded, and still resolves it', async () => {
    const warn = vi.mocked(Logger.prototype.warn);
    warn.mockClear();
    const { token, secret } = stored();
    vi.mocked(apiTokens.touchLastUsedAt).mockRejectedValue(
      Object.assign(new Error('bad value: "payroll for Ana"'), {
        code: '22P02',
        severity: 'ERROR',
      }),
    );

    await expect(resolver.resolve(secret, request())).resolves.toMatchObject({
      credentialId: token.id,
    });

    await vi.waitFor(() =>
      expect(warn.mock.calls).toStrictEqual([
        [
          {
            message: 'Could not record token usage',
            tokenId: token.id,
            error: 'database error 22P02',
          },
        ],
      ]),
    );
  });
});
