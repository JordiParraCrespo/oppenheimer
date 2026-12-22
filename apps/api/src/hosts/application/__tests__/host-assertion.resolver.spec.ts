import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { CacheService } from '@oppenheimer/backend-cache';
import { None, Some } from 'oxide.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CredentialOwnerPort } from '../../../auth/application/credential-owner.port';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HostEntity } from '../../domain/host.entity';
import { keyFingerprint } from '../../infrastructure/host-assertion.util';
import { HostAssertionResolver } from '../host-assertion.resolver';

/**
 * The host credential, end to end minus Redis and Postgres.
 *
 * Every case below is a way in which an assertion can be wrong, and all of them
 * have to produce the same `HOSTS_005`: the endpoint must not become a way of
 * finding out which check refused you.
 */

const CONTROL_PLANE = 'https://api.example.com';
const NOW = new Date('2026-09-19T12:00:00Z');

function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const base64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
  return { privateKey, base64, fingerprint: keyFingerprint(base64) as string };
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

function assertion(privateKey: KeyObject, claims: Record<string, unknown>): string {
  const header = base64url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }));
  const payload = base64url(JSON.stringify(claims));
  const signature = sign(null, Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${base64url(signature)}`;
}

/** The claims the runner signs on every dial (`NewBootClaims`). */
function bootClaims(hostId: string, overrides: Record<string, unknown> = {}) {
  return {
    iss: hostId,
    sub: hostId,
    aud: CONTROL_PLANE,
    jti: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
    iat: Math.floor(NOW.getTime() / 1000),
    exp: Math.floor(NOW.getTime() / 1000) + 300,
    ...overrides,
  };
}

function hostWith(props: {
  publicKey: string;
  publicKeyFingerprint: string;
  unpairedAt?: Date | null;
}): HostEntity {
  return HostEntity.create({
    id: 'host-1',
    props: {
      ownerUserId: 'jordi',
      name: 'Dev box',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities: null,
      lastSeenAt: null,
      unpairedAt: null,
      issuedVerified: true,
      ...props,
    },
  });
}

describe('HostAssertionResolver', () => {
  let hosts: Pick<HostRepositoryPort, 'findOneByIdForMachine'>;
  let cache: Pick<CacheService, 'setIfAbsent'>;
  let resolver: HostAssertionResolver;
  let owners: { findActiveOwner: ReturnType<typeof vi.fn> };
  let legacyMarkers: { isBurned: ReturnType<typeof vi.fn> };
  let current: ReturnType<typeof keypair>;

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    current = keypair();
    hosts = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(
        Some(
          hostWith({
            publicKey: current.base64,
            publicKeyFingerprint: current.fingerprint,
          }),
        ),
      ),
    };
    cache = { setIfAbsent: vi.fn().mockResolvedValue(true) };
    const configService = {
      get: (key: string) => (key === 'hosts.controlPlaneUrl' ? CONTROL_PLANE : undefined),
    } as unknown as ConfigService;

    owners = { findActiveOwner: vi.fn().mockResolvedValue({ id: 'jordi' }) };
    legacyMarkers = { isBurned: vi.fn().mockResolvedValue(false) };
    resolver = new HostAssertionResolver(
      hosts as HostRepositoryPort,
      cache as CacheService,
      configService,
      owners as unknown as CredentialOwnerPort,
      legacyMarkers,
    );
  });

  const verify = (token: string) => resolver.verify(token);

  it('accepts an assertion the host signed, and reports its expiry', async () => {
    await expect(verify(assertion(current.privateKey, bootClaims('host-1')))).resolves.toEqual({
      hostId: 'host-1',
      expiresAt: new Date(NOW.getTime() + 300_000),
      unpaired: false,
    });
  });

  it('burns the token id for the rest of its life', async () => {
    await verify(assertion(current.privateKey, bootClaims('host-1')));

    // The TTL is the token's own remaining lifetime plus the skew tolerated on
    // the expiry, so the marker outlives every window in which the token would
    // still be accepted.
    expect(cache.setIfAbsent).toHaveBeenCalledWith(
      expect.stringContaining('host-1'),
      expect.any(String),
      330,
    );
  });

  it('refuses a replay', async () => {
    vi.mocked(cache.setIfAbsent).mockResolvedValue(false);

    await expect(verify(assertion(current.privateKey, bootClaims('host-1')))).rejects.toMatchObject(
      {
        code: 'HOSTS_005',
      },
    );
  });

  // TODO(remove after #162 has been live once): with the legacy check.
  it('refuses a replay of a token burned before the cache prefixed its keys', async () => {
    // The first use was on a replica that wrote the unprefixed marker; the
    // prefixed key is free, so only the legacy check stands in the way.
    legacyMarkers.isBurned.mockResolvedValue(true);

    await expect(verify(assertion(current.privateKey, bootClaims('host-1')))).rejects.toMatchObject(
      { code: 'HOSTS_005' },
    );
    expect(legacyMarkers.isBurned).toHaveBeenCalledWith('host-1', bootClaims('host-1').jti);
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('refuses an assertion signed by another key', async () => {
    const stranger = keypair();

    await expect(
      verify(assertion(stranger.privateKey, bootClaims('host-1'))),
    ).rejects.toMatchObject({ code: 'HOSTS_005' });
    // Nothing is burned when the signature does not hold: a forged `jti` must not
    // be able to lock out the real one.
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  const now = Math.floor(NOW.getTime() / 1000);
  const without = (claim: 'jti' | 'iat') => {
    const { [claim]: _dropped, ...rest } = bootClaims('host-1');
    return rest;
  };

  // Each row changes one thing about the assertion the first test accepts, and
  // every one of them is the same opaque answer.
  it.each<[string, () => string]>([
    [
      'an expired assertion',
      () => assertion(current.privateKey, bootClaims('host-1', { exp: now - 120 })),
    ],
    // Accepting it would silently widen the replay window the burn is sized against.
    [
      'one that claims to live longer than a boot token',
      () => assertion(current.privateKey, bootClaims('host-1', { exp: now + 86_400 })),
    ],
    [
      'one minted for another control plane',
      () =>
        assertion(
          current.privateKey,
          bootClaims('host-1', { aud: 'https://api.someone-else.com' }),
        ),
    ],
    [
      'one whose issuer and subject disagree',
      () => assertion(current.privateKey, bootClaims('host-1', { iss: 'host-2' })),
    ],
    ['one with no token id to burn', () => assertion(current.privateKey, without('jti'))],
    [
      'one minted with a longer life than a boot token',
      () =>
        assertion(
          current.privateKey,
          bootClaims('host-1', { iat: now - 7 * 24 * 3600, exp: now + 240 }),
        ),
    ],
    [
      'one issued in the future',
      () => assertion(current.privateKey, bootClaims('host-1', { iat: now + 600 })),
    ],
    [
      'one with no issued-at to measure its life against',
      () => assertion(current.privateKey, without('iat')),
    ],
    // Past the `Date` range the instant is invalid, and no bound compared against it holds or fails.
    [
      'one whose expiry is past any date there is',
      () => assertion(current.privateKey, bootClaims('host-1', { exp: 1e15 })),
    ],
    [
      'one issued before any date there is',
      () => assertion(current.privateKey, bootClaims('host-1', { iat: -1e15 })),
    ],
    [
      'one whose life spans every date there is',
      () =>
        assertion(
          current.privateKey,
          bootClaims('host-1', { iat: -8_640_000_000_000, exp: 8_640_000_000_000 }),
        ),
    ],
    ['something that is not an assertion at all', () => 'oppenheimer_pat_abc'],
  ])('refuses %s', async (_case, token) => {
    await expect(verify(token())).rejects.toMatchObject({ code: 'HOSTS_005' });
  });

  it('ignores a trailing slash on the audience', async () => {
    const claims = bootClaims('host-1', { aud: `${CONTROL_PLANE}/` });

    await expect(verify(assertion(current.privateKey, claims))).resolves.toMatchObject({
      hostId: 'host-1',
    });
  });

  it('refuses an unknown host', async () => {
    vi.mocked(hosts.findOneByIdForMachine).mockResolvedValue(None);

    await expect(verify(assertion(current.privateKey, bootClaims('host-1')))).rejects.toMatchObject(
      {
        code: 'HOSTS_005',
      },
    );
  });

  it('refuses the host of an owner who may not act, with the one opaque answer', async () => {
    // `CREDENTIAL_OWNER` answers null for a banned or deactivated owner.
    owners.findActiveOwner.mockResolvedValue(null);

    await expect(verify(assertion(current.privateKey, bootClaims('host-1')))).rejects.toMatchObject(
      { code: 'HOSTS_005' },
    );
    expect(owners.findActiveOwner).toHaveBeenCalledWith('jordi');
  });

  describe('a host that has been unpaired', () => {
    it('still proves who it is, and says it was unpaired', async () => {
      vi.mocked(hosts.findOneByIdForMachine).mockResolvedValue(
        Some(
          hostWith({
            publicKey: current.base64,
            publicKeyFingerprint: current.fingerprint,
            unpairedAt: new Date(NOW.getTime() - 60_000),
          }),
        ),
      );

      await expect(
        verify(assertion(current.privateKey, bootClaims('host-1'))),
      ).resolves.toMatchObject({ hostId: 'host-1', unpaired: true });
    });
  });
});
