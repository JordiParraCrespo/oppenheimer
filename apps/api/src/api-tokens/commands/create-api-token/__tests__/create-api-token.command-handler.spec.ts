import { CapabilitiesService, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { defineAbilitiesFromPermissions, type OrganizationId } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { credentialOwnerFake } from '../../../../auth/__tests__/auth-ports.spec-support';
import { CredentialIssuanceResolver } from '../../../../auth/application/credential-issuance.resolver';
import type { CredentialOwnerPort } from '../../../../auth/application/credential-owner.port';
import type { CredentialOwner } from '../../../../auth/domain/scope-context.types';
import { abilityFactoryFake } from '../../../../roles/__tests__/roles-collaborators.spec-support';
import type { AbilityFactory } from '../../../../roles/application/ability.factory';
import {
  apiTokenRepositoryFake,
  organizationMembershipReaderFake,
} from '../../../__tests__/api-tokens-ports.spec-support';
import type { ApiTokenRepositoryPort } from '../../../database/api-token.repository.port';
import type { OrganizationMembershipReaderPort } from '../../../database/organization-membership.repository.port';
import type { ApiTokenEntity } from '../../../domain/api-token.entity';
import { CreateApiTokenCommand } from '../create-api-token.command';
import { CreateApiTokenCommandHandler } from '../create-api-token.command-handler';

const ADMIN_PERMISSIONS = [{ action: 'manage', subject: 'all' }];
const READER_PERMISSIONS = [{ action: 'read', subject: 'User' }];

const NOW = Time.fromDate(new Date('2026-03-03T10:00:00Z'));

describe('CreateApiTokenCommandHandler', () => {
  let service: CreateApiTokenCommandHandler;
  let repo: Pick<ApiTokenRepositoryPort, 'insertWithinLimit'>;
  let memberships: OrganizationMembershipReaderPort;
  let abilityFactory: Pick<AbilityFactory, 'createForUser'>;
  let owners: CredentialOwnerPort;
  let clock: FakeClock;

  const owner = (overrides: Partial<CredentialOwner> = {}): CredentialOwner => ({
    id: testId('user-1'),
    email: 'owner@example.com',
    firstName: 'Owner',
    lastName: 'Example',
    role: 'user',
    isActive: true,
    emailVerified: true,
    ...overrides,
  });

  const useAbility = (permissions: { action: string; subject: string }[]) => {
    vi.mocked(abilityFactory.createForUser).mockResolvedValue(
      defineAbilitiesFromPermissions(permissions),
    );
  };

  const command = (
    overrides: Partial<ConstructorParameters<typeof CreateApiTokenCommand>[0]> = {},
  ) =>
    new CreateApiTokenCommand({
      actor: { id: testId('user-1'), role: 'user' },
      name: 'CI deploy',
      scopes: ['users:read'],
      ...overrides,
    });

  beforeEach(() => {
    repo = {
      insertWithinLimit: vi.fn().mockResolvedValue('inserted'),
    };
    memberships = organizationMembershipReaderFake({
      findOrganizationIdsForUser: vi.fn().mockResolvedValue(['org-1']),
    });
    abilityFactory = { createForUser: vi.fn() };
    useAbility(ADMIN_PERMISSIONS);
    owners = credentialOwnerFake({
      requireActiveOwner: vi.fn().mockResolvedValue(owner()),
    });

    clock = new FakeClock(NOW);
    service = new CreateApiTokenCommandHandler(
      apiTokenRepositoryFake(repo),
      memberships,
      abilityFactoryFake(abilityFactory),
      new CredentialIssuanceResolver(owners, new CapabilitiesService({ email_delivery: true })),
      clock,
    );
  });

  const insertedToken = () => vi.mocked(repo.insertWithinLimit).mock.calls[0][0] as ApiTokenEntity;

  it('mints a token and returns the secret exactly once', async () => {
    const result = await service.execute(command());

    expect(repo.insertWithinLimit).toHaveBeenCalledTimes(1);
    expect(result.secret).toMatch(/^oppenheimer_pat_/);
    expect(result.tokenId).toBe(insertedToken().id);
  });

  // Pre-account squatting: someone registers the victim's address first and
  // mints a token that would outlive the real owner's password reset.
  it('refuses an account whose email is not verified, and writes nothing', async () => {
    vi.mocked(owners.requireActiveOwner).mockResolvedValue(owner({ emailVerified: false }));

    await expect(service.execute(command())).rejects.toMatchObject({ code: 'TOKEN_010' });
    expect(owners.requireActiveOwner).toHaveBeenCalledWith('user-1');
    expect(repo.insertWithinLimit).not.toHaveBeenCalled();
  });

  // A password reset refuses every credential whose chain began before it.
  // Regression: a request on a pre-reset token that raced the reset minted a
  // token stamped "now", which outlived the reset.
  it('stamps the new token with the issue time of the credential that minted it', async () => {
    const minterIssuedAt = new Date('2026-01-01T00:00:00.000Z');
    await service.execute(
      command({ actor: { id: testId('user-1'), role: 'user', issuedUnder: minterIssuedAt } }),
    );

    expect(insertedToken().issuedAt).toEqual(minterIssuedAt);
  });

  it('starts a token’s chain at its mint when the minter’s is unknown or in the future', async () => {
    const issuedUnder = NOW.add(Duration.minutes(1)).toDate();
    await service.execute(command({ actor: { id: testId('user-1'), role: 'user', issuedUnder } }));

    expect(insertedToken().issuedAt).toEqual(NOW.toDate());
  });

  it('never persists the secret, only its digest', async () => {
    const result = await service.execute(command());
    const stored = insertedToken();

    expect(stored.tokenHash).not.toBe(result.secret);
    expect(JSON.stringify(stored)).not.toContain(result.secret);
  });

  it('rebuilds the ability from the actor’s roles rather than trusting the request', async () => {
    await service.execute(command({ actor: { id: testId('user-1'), role: 'user' } }));

    expect(abilityFactory.createForUser).toHaveBeenCalledWith(
      { id: 'user-1', role: 'user' },
      { organizationId: null },
    );
  });

  it('refuses scopes the creator does not hold, naming them', async () => {
    useAbility(READER_PERMISSIONS);

    // The catalog message titles the problem type; the scopes this particular
    // request over-reached on are the problem's detail (RFC 7807).
    await expect(
      service.execute(command({ scopes: ['users:read', 'roles:write'] })),
    ).rejects.toMatchObject({
      code: 'TOKEN_002',
      detail: expect.stringContaining('roles:write'),
      extensions: { ungrantableScopes: ['roles:write'] },
    });
    expect(repo.insertWithinLimit).not.toHaveBeenCalled();
  });

  it('allows scopes the creator does hold', async () => {
    useAbility(READER_PERMISSIONS);

    await expect(service.execute(command({ scopes: ['users:read'] }))).resolves.toBeDefined();
  });

  it('always allows the profile group, which governs the caller’s own account', async () => {
    useAbility([]);

    await expect(service.execute(command({ scopes: ['profile:read'] }))).resolves.toBeDefined();
  });

  it('refuses to scope a token to an organization the creator is not a member of', async () => {
    await expect(
      service.execute(command({ organizationIds: [testId('org-2')] })),
    ).rejects.toMatchObject({
      code: 'TOKEN_008',
    });
    expect(repo.insertWithinLimit).not.toHaveBeenCalled();
  });

  it('accepts an organization the creator belongs to', async () => {
    await service.execute(command({ organizationIds: [testId('org-1')] }));
    expect(insertedToken().organizationIds).toEqual(['org-1']);
  });

  it('skips the membership lookup when no organization is requested', async () => {
    await service.execute(command());
    expect(memberships.findOrganizationIdsForUser).not.toHaveBeenCalled();
  });

  it('mints as of the instant it was asked, however long its reads take', async () => {
    vi.mocked(abilityFactory.createForUser).mockImplementation(async () => {
      clock.advance(Duration.minutes(1));
      return defineAbilitiesFromPermissions(ADMIN_PERMISSIONS);
    });

    await service.execute(command({ expiresInDays: 1 }));

    expect(insertedToken().issuedAt).toEqual(NOW.toDate());
    expect(insertedToken().expiresAt).toEqual(NOW.add(Duration.days(1)).toDate());
    expect(repo.insertWithinLimit).toHaveBeenCalledWith(insertedToken(), 50, NOW.toDate());
  });

  it('refuses once the active token limit is reached', async () => {
    vi.mocked(repo.insertWithinLimit).mockResolvedValue('limit_reached');

    await expect(service.execute(command())).rejects.toMatchObject({
      code: 'TOKEN_009',
    });
    // The limit is checked where the token is written, in one step.
    expect(repo.insertWithinLimit).toHaveBeenCalledWith(insertedToken(), 50, NOW.toDate());
  });

  it('passes through the requested lifetime and IP allowlist', async () => {
    await service.execute(command({ expiresInDays: 7, ipAllowlist: ['203.0.113.0/24'] }));

    const stored = insertedToken();
    expect(stored.expiresAt).toEqual(NOW.add(Duration.days(7)).toDate());
    expect(stored.ipAllowlist).toEqual(['203.0.113.0/24']);
  });

  describe('minted with a token rather than a browser session', () => {
    const narrow = {
      scopes: ['tokens:write' as const],
      organizationIds: [testId<OrganizationId>('org-1')],
    };

    it('refuses scopes the presenting token lacks, though its owner holds them, and writes nothing', async () => {
      await expect(
        service.execute(
          command({
            actor: { id: testId('user-1'), role: 'user', credential: narrow },
            scopes: ['hosts:write', 'tokens:write'],
            organizationIds: [testId('org-1')],
          }),
        ),
      ).rejects.toMatchObject({
        code: 'TOKEN_002',
        extensions: { ungrantableScopes: ['hosts:write'] },
      });
      expect(repo.insertWithinLimit).not.toHaveBeenCalled();
    });

    it('refuses to drop or widen the organizations the presenting token is pinned to', async () => {
      for (const organizationIds of [
        undefined,
        [testId<OrganizationId>('org-1'), testId<OrganizationId>('org-2')],
      ]) {
        await expect(
          service.execute(
            command({
              actor: { id: testId('user-1'), role: 'user', credential: narrow },
              scopes: ['tokens:write'],
              organizationIds,
            }),
          ),
        ).rejects.toMatchObject({ code: 'TOKEN_002' });
      }
      expect(repo.insertWithinLimit).not.toHaveBeenCalled();
    });

    it('mints within the presenting token’s reach, a write scope covering its read', async () => {
      await service.execute(
        command({
          actor: {
            id: testId('user-1'),
            role: 'user',
            credential: {
              scopes: ['tokens:write', 'hosts:write'],
              organizationIds: [testId('org-1')],
            },
          },
          scopes: ['hosts:read'],
          organizationIds: [testId('org-1')],
        }),
      );
      expect(repo.insertWithinLimit).toHaveBeenCalledTimes(1);
    });

    const inDays = (days: number) => NOW.add(Duration.days(days)).toDate();

    it('refuses a token that would outlive the presenting token, or never expire, and writes nothing', async () => {
      const expiring = { ...narrow, expiresAt: inDays(7) };
      for (const expiresInDays of [null, undefined, 8]) {
        await expect(
          service.execute(
            command({
              actor: { id: testId('user-1'), role: 'user', credential: expiring },
              scopes: ['tokens:write'],
              organizationIds: [testId('org-1')],
              expiresInDays,
            }),
          ),
        ).rejects.toMatchObject({ code: 'TOKEN_002', extensions: { ungrantableScopes: [] } });
      }
      expect(repo.insertWithinLimit).not.toHaveBeenCalled();
    });

    it('mints a token that expires before the presenting token does', async () => {
      await service.execute(
        command({
          actor: {
            id: testId('user-1'),
            role: 'user',
            credential: { ...narrow, expiresAt: inDays(7) },
          },
          scopes: ['tokens:write'],
          organizationIds: [testId('org-1')],
          expiresInDays: 6,
        }),
      );
      expect(repo.insertWithinLimit).toHaveBeenCalledTimes(1);
    });

    it('refuses a token accepted from more addresses than the presenting token, and writes nothing', async () => {
      const bound = { ...narrow, ipAllowlist: ['203.0.113.0/24'] };
      for (const ipAllowlist of [undefined, [], ['198.51.100.7'], ['203.0.112.0/23']]) {
        await expect(
          service.execute(
            command({
              actor: { id: testId('user-1'), role: 'user', credential: bound },
              scopes: ['tokens:write'],
              organizationIds: [testId('org-1')],
              ipAllowlist,
            }),
          ),
        ).rejects.toMatchObject({ code: 'TOKEN_002', extensions: { ungrantableScopes: [] } });
      }
      expect(repo.insertWithinLimit).not.toHaveBeenCalled();
    });

    it('mints a token whose addresses lie within the presenting token’s', async () => {
      await service.execute(
        command({
          actor: {
            id: testId('user-1'),
            role: 'user',
            credential: { ...narrow, ipAllowlist: ['203.0.113.0/24'] },
          },
          scopes: ['tokens:write'],
          organizationIds: [testId('org-1')],
          ipAllowlist: ['203.0.113.7', '203.0.113.128/25'],
        }),
      );
      expect(repo.insertWithinLimit).toHaveBeenCalledTimes(1);
    });
  });
});
