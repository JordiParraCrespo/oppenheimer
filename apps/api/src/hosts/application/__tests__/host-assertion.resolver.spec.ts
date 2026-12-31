import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  type CredentialOwnerFake,
  credentialOwnerFake,
} from '../../../auth/__tests__/auth-ports.spec-support';
import { activeOwner } from '../../__tests__/host-rows.spec-support';
import {
  type HostRepositoryFake,
  hostRepositoryFake,
} from '../../__tests__/hosts-ports.spec-support';
import { HostEntity } from '../../domain/host.entity';
import { keyFingerprint } from '../../infrastructure/host-assertion.util';
import type { LegacyReplayMarkerPort } from '../../infrastructure/legacy-replay-marker.port';
import { HostAssertionResolver } from '../credentials/host-assertion.resolver';

/**
 * The host credential, end to end minus Redis and Postgres.
 *
 * Every case below is a way in which an assertion can be wrong, and all of them
 * have to produce the same `HOSTS_005`: the endpoint must not become a way of
 * finding out which check refused you.
 */

const CONTROL_PLANE = 'https://api.example.com';
const HOST_ID = testId<HostId>('7d1f0c3e-5a2b-4c6d-8e9f-0a1b2c3d4e5f');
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
function bootClaims(hostId: HostId, overrides: Record<string, unknown> = {}) {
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
    id: HOST_ID,
    props: {
      ownerUserId: testId('jordi'),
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
  let hosts: HostRepositoryFake;
  let cache: ReturnType<typeof memoryCacheFake>;
  let resolver: HostAssertionResolver;
  let owners: CredentialOwnerFake;
  let legacyMarkers: { isBurned: Mock<LegacyReplayMarkerPort['isBurned']> };
  let current: ReturnType<typeof keypair>;

  beforeEach(() => {
    current = keypair();
    const paired = hostWith({
      publicKey: current.base64,
      publicKeyFingerprint: current.fingerprint,
    });
    hosts = hostRepositoryFake({ findOneByIdForMachine: async () => Some(paired) });
    cache = memoryCacheFake();
    owners = credentialOwnerFake({
      findActiveOwner: async () => activeOwner({ id: testId('jordi') }),
    });
    legacyMarkers = { isBurned: vi.fn(async () => false) };
    resolver = new HostAssertionResolver(
      hosts,
      cache,
      new ConfigService({ 'hosts.controlPlaneUrl': CONTROL_PLANE }),
      owners,
      legacyMarkers,
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const verify = (token: string) => resolver.verify(token);

  it('accepts an assertion the host signed, and reports its expiry', async () => {
    await expect(verify(assertion(current.privateKey, bootClaims(HOST_ID)))).resolves.toEqual({
      hostId: HOST_ID,
      expiresAt: Time.fromDate(NOW).add(Duration.minutes(5)).toDate(),
      unpaired: false,
    });
  });

  it('burns the token id for the rest of its life', async () => {
    await verify(assertion(current.privateKey, bootClaims(HOST_ID)));

    // The TTL is the token's own remaining lifetime plus the skew tolerated on
    // the expiry, so the marker outlives every window in which the token would
    // still be accepted.
    expect(cache.setIfAbsent).toHaveBeenCalledWith(
      expect.stringContaining(HOST_ID),
      expect.any(String),
      330,
    );
  });

  it('refuses a replay', async () => {
    cache.setIfAbsent.mockResolvedValue(false);

    await expect(verify(assertion(current.privateKey, bootClaims(HOST_ID)))).rejects.toMatchObject({
      code: 'HOSTS_005',
    });
  });

  // TODO(remove after #162 has been live once): with the legacy check.
  it('refuses a replay of a token burned before the cache prefixed its keys', async () => {
    // The first use was on a replica that wrote the unprefixed marker; the
    // prefixed key is free, so only the legacy check stands in the way.
    legacyMarkers.isBurned.mockResolvedValue(true);

    await expect(verify(assertion(current.privateKey, bootClaims(HOST_ID)))).rejects.toMatchObject({
      code: 'HOSTS_005',
    });
    expect(legacyMarkers.isBurned).toHaveBeenCalledWith(HOST_ID, bootClaims(HOST_ID).jti);
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  it('refuses an assertion signed by another key', async () => {
    const stranger = keypair();

    await expect(verify(assertion(stranger.privateKey, bootClaims(HOST_ID)))).rejects.toMatchObject(
      { code: 'HOSTS_005' },
    );
    // Nothing is burned when the signature does not hold: a forged `jti` must not
    // be able to lock out the real one.
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
  });

  const now = Math.floor(NOW.getTime() / 1000);
  const without = (...claims: ('jti' | 'iat' | 'iss' | 'sub')[]) => {
    const entries = Object.entries(bootClaims(HOST_ID));
    return Object.fromEntries(entries.filter(([name]) => !claims.some((claim) => claim === name)));
  };

  // Each row changes one thing about the assertion the first test accepts, and
  // every one of them is the same opaque answer.
  it.each<[string, () => string]>([
    [
      'an expired assertion',
      () => assertion(current.privateKey, bootClaims(HOST_ID, { exp: now - 120 })),
    ],
    // Accepting it would silently widen the replay window the burn is sized against.
    [
      'one that claims to live longer than a boot token',
      () => assertion(current.privateKey, bootClaims(HOST_ID, { exp: now + 86_400 })),
    ],
    [
      'one minted for another control plane',
      () =>
        assertion(current.privateKey, bootClaims(HOST_ID, { aud: 'https://api.someone-else.com' })),
    ],
    [
      'one whose issuer and subject disagree',
      () =>
        assertion(
          current.privateKey,
          bootClaims(HOST_ID, { iss: '0b6f3a52-7c1e-4d8a-9e35-2f4a6b8c0d1e' }),
        ),
    ],
    ['one that names no host at all', () => assertion(current.privateKey, without('iss', 'sub'))],
    ['one with no token id to burn', () => assertion(current.privateKey, without('jti'))],
    [
      'one minted with a longer life than a boot token',
      () =>
        assertion(
          current.privateKey,
          bootClaims(HOST_ID, { iat: now - Duration.days(7).toSeconds(), exp: now + 240 }),
        ),
    ],
    [
      'one issued in the future',
      () => assertion(current.privateKey, bootClaims(HOST_ID, { iat: now + 600 })),
    ],
    [
      'one with no issued-at to measure its life against',
      () => assertion(current.privateKey, without('iat')),
    ],
    // Past the `Date` range the instant is invalid, and no bound compared against it holds or fails.
    [
      'one whose expiry is past any date there is',
      () => assertion(current.privateKey, bootClaims(HOST_ID, { exp: 1e15 })),
    ],
    [
      'one issued before any date there is',
      () => assertion(current.privateKey, bootClaims(HOST_ID, { iat: -1e15 })),
    ],
    [
      'one whose life spans every date there is',
      () =>
        assertion(
          current.privateKey,
          bootClaims(HOST_ID, { iat: -8_640_000_000_000, exp: 8_640_000_000_000 }),
        ),
    ],
    ['something that is not an assertion at all', () => 'oppenheimer_pat_abc'],
  ])('refuses %s', async (_case, token) => {
    await expect(verify(token())).rejects.toMatchObject({ code: 'HOSTS_005' });
  });

  // Regression: the lookup comes before the signature, so anyone's text reached a
  // uuid column, and Postgres's refusal was answered as a failure of ours.
  it('refuses a subject that is not a uuid without looking it up', async () => {
    const claims = bootClaims(HOST_ID, { iss: 'my-laptop', sub: 'my-laptop' });

    await expect(verify(assertion(keypair().privateKey, claims))).rejects.toMatchObject({
      code: 'HOSTS_005',
      status: 401,
    });
    expect(hosts.findOneByIdForMachine).not.toHaveBeenCalled();
  });

  it('ignores a trailing slash on the audience', async () => {
    const claims = bootClaims(HOST_ID, { aud: `${CONTROL_PLANE}/` });

    await expect(verify(assertion(current.privateKey, claims))).resolves.toMatchObject({
      hostId: HOST_ID,
    });
  });

  it('refuses an unknown host', async () => {
    hosts.findOneByIdForMachine.mockResolvedValue(None);

    await expect(verify(assertion(current.privateKey, bootClaims(HOST_ID)))).rejects.toMatchObject({
      code: 'HOSTS_005',
    });
  });

  it('refuses the host of an owner who may not act, with the one opaque answer', async () => {
    // `CREDENTIAL_OWNER` answers null for a banned or deactivated owner.
    owners.findActiveOwner.mockResolvedValue(null);

    await expect(verify(assertion(current.privateKey, bootClaims(HOST_ID)))).rejects.toMatchObject({
      code: 'HOSTS_005',
    });
    expect(owners.findActiveOwner).toHaveBeenCalledWith('jordi');
  });

  describe('a host that has been unpaired', () => {
    it('still proves who it is, and says it was unpaired', async () => {
      hosts.findOneByIdForMachine.mockResolvedValue(
        Some(
          hostWith({
            publicKey: current.base64,
            publicKeyFingerprint: current.fingerprint,
            unpairedAt: Time.fromDate(NOW).subtract(Duration.minutes(1)).toDate(),
          }),
        ),
      );

      await expect(
        verify(assertion(current.privateKey, bootClaims(HOST_ID))),
      ).resolves.toMatchObject({ hostId: HOST_ID, unpaired: true });
    });
  });
});
