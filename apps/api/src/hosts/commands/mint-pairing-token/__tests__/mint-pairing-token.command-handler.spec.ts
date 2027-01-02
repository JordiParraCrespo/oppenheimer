import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { CapabilitiesService, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { credentialOwnerFake } from '../../../../auth/__tests__/auth-ports.spec-support';
import { CredentialIssuanceResolver } from '../../../../auth/application/credential-issuance.resolver';
import type { CredentialOwnerPort } from '../../../../auth/application/credential-owner.port';
import { hostPairingTokenRepositoryFake } from '../../../__tests__/hosts-ports.spec-support';
import type { HostPairingTokenRepositoryPort } from '../../../database/host-pairing-token.repository.port';
import { HostPairingTokenEntity } from '../../../domain/pairing/host-pairing-token.entity';
import { hashPairingTokenSecret } from '../../../domain/pairing/pairing-token-secret.factory';
import { RunnerReleaseConfig } from '../../../infrastructure/runner-release.config';
import { MintPairingTokenCommand } from '../mint-pairing-token.command';
import { MintPairingTokenCommandHandler } from '../mint-pairing-token.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

/** The pairing settings `hosts.config.ts` registers, at their defaults. */
const MAX_SPENDABLE_TOKENS = 5;
const configWith = (overrides: Record<string, number> = {}) =>
  new ConfigService({
    'hosts.pairingTokenTtlSeconds': 3_600,
    'hosts.maxUnspentPairingTokens': MAX_SPENDABLE_TOKENS,
    ...overrides,
  });
const config = configWith();

describe('MintPairingTokenCommandHandler', () => {
  let tokens: Pick<HostPairingTokenRepositoryPort, 'insertWithinCap' | 'findOneById'>;
  let release: RunnerReleaseConfig;
  let handler: MintPairingTokenCommandHandler;
  let emailVerified: boolean;
  let owners: CredentialOwnerPort;

  beforeEach(() => {
    tokens = {
      insertWithinCap: vi.fn().mockResolvedValue(true),
      findOneById: vi.fn().mockResolvedValue(None),
    };
    release = new RunnerReleaseConfig(
      new ConfigService({
        'hosts.installUrl': 'https://get.example.com/install.sh',
        'hosts.releaseBaseUrl': 'https://get.example.com/releases',
        'hosts.releaseChannel': 'stable',
        'hosts.signingKeyFingerprint': 'f'.repeat(64),
        'hosts.installSha256': 'ab'.repeat(32),
      }),
    );
    emailVerified = true;
    owners = credentialOwnerFake({
      requireActiveOwner: vi.fn(async (id: UserId) => ({
        id,
        email: 'jordi@example.com',
        firstName: 'Jordi',
        lastName: 'Owner',
        role: 'user',
        isActive: true,
        emailVerified,
      })),
    });
    handler = new MintPairingTokenCommandHandler(
      hostPairingTokenRepositoryFake(tokens),
      release,
      config,
      new CredentialIssuanceResolver(owners, new CapabilitiesService({ email_delivery: true })),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const scope = emptyScope(testId('jordi'));
  const command = (replaces?: string) =>
    new MintPairingTokenCommand({
      userId: testId('jordi'),
      scope,
      name: 'Dev box',
      createdFromIp: '203.0.113.7',
      replaces,
    });
  const inserted = () => vi.mocked(tokens.insertWithinCap).mock.calls[0][0];
  const fence = () => vi.mocked(tokens.insertWithinCap).mock.calls[0][1];

  // Pre-account squatting: a paired host survives the real owner's password
  // reset. Regression: an account that never proved its address could pair one.
  it('refuses an account whose email is not verified, and writes nothing', async () => {
    emailVerified = false;

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'TOKEN_010' });
    expect(tokens.insertWithinCap).not.toHaveBeenCalled();
  });

  it('leaves the cap to the write, and refuses when the write finds no room', async () => {
    vi.mocked(tokens.insertWithinCap).mockResolvedValueOnce(false);

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_006' });
    expect(fence().cap).toBe(MAX_SPENDABLE_TOKENS);
  });

  it('revokes the token it replaces inside the same write', async () => {
    const old = HostPairingTokenEntity.mint({
      ownerUserId: testId('jordi'),
      intendedName: 'Dev box',
      prefix: 'opr_reg_abcdef',
      tokenHash: 'cd'.repeat(32),
      createdFromIp: null,
      expiresAt: Time.now().add(Duration.minutes(1)).toDate(),
      issuedVerified: true,
    });
    vi.mocked(tokens.findOneById).mockResolvedValueOnce(Some(old));

    await handler.execute(command(old.id));

    expect(tokens.findOneById).toHaveBeenCalledWith(scope, old.id);
    expect(fence().replacing).toBe(old);
    expect(old.revokedAt).toEqual(NOW);
    expect(fence().now).toEqual(NOW);
  });

  it('mints nothing when the token it should replace is not the caller’s', async () => {
    await expect(handler.execute(command('someone-elses'))).rejects.toMatchObject({
      code: 'HOSTS_002',
    });
    expect(tokens.insertWithinCap).not.toHaveBeenCalled();
  });

  it('hands back the installer digest the deployment published', async () => {
    const result = await handler.execute(command());
    expect(result.installScriptSha256).toBe('ab'.repeat(32));
  });

  it('stores only the digest of the secret it hands back', async () => {
    const result = await handler.execute(command());

    const token = inserted();
    const secret = /REGISTRATION_TOKEN=(\S+)/.exec(result.installCommand)?.[1] as string;

    expect(secret).toMatch(/^opr_reg_/);
    expect(token.tokenHash).toBe(hashPairingTokenSecret(secret));
    // Nothing anywhere holds the secret itself, so nothing can hand it out twice.
    expect(JSON.stringify(token)).not.toContain(secret);
  });

  it('shows a prefix that identifies the row without revealing it', async () => {
    await handler.execute(command());

    const token = inserted();
    expect(token.prefix).toMatch(/^opr_reg_.{6}$/);
  });

  it('records the intended name and where the mint came from', async () => {
    await handler.execute(command());

    const token = inserted();
    expect(token).toMatchObject({ intendedName: 'Dev box', createdFromIp: '203.0.113.7' });
    expect(token.ownerUserId).toBe('jordi');
  });

  it('honours a deployment’s own lifetime, in the expiry and in the refusal', async () => {
    handler = new MintPairingTokenCommandHandler(
      hostPairingTokenRepositoryFake(tokens),
      release,
      configWith({ 'hosts.pairingTokenTtlSeconds': 900 }),
      new CredentialIssuanceResolver(owners, new CapabilitiesService({ email_delivery: true })),
      new FakeClock(Time.fromDate(NOW)),
    );
    await handler.execute(command());

    expect(inserted().expiresAt).toEqual(new Date('2026-12-01T10:15:00Z'));

    vi.mocked(tokens.insertWithinCap).mockResolvedValueOnce(false);
    await expect(handler.execute(command())).rejects.toMatchObject({
      code: 'HOSTS_006',
      detail: expect.stringContaining('15 minutes'),
    });
  });

  it('refuses to mint what nobody could spend', async () => {
    vi.spyOn(release, 'isConfigured', 'get').mockReturnValue(false);

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_004' });
    expect(tokens.insertWithinCap).not.toHaveBeenCalled();
  });
});
