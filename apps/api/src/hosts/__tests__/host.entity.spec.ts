import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { HostUnpairedDomainEvent } from '../domain/events/host-unpaired.domain-event';
import { HostEntity, platformLabelOf } from '../domain/host.entity';
import { keyFingerprint } from '../infrastructure/host-assertion.util';

const NOW = new Date('2026-12-01T10:00:00Z');

function key() {
  const { publicKey } = generateKeyPairSync('ed25519');
  const base64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
  return { base64, fingerprint: keyFingerprint(base64) as string };
}

function host(overrides: Partial<Parameters<typeof HostEntity.create>[0]['props']> = {}) {
  const current = key();
  return HostEntity.create({
    id: testId('host-1'),
    props: {
      ownerUserId: testId('jordi'),
      name: 'Dev box',
      hostname: 'devbox.local',
      os: 'macos',
      arch: 'arm64',
      runnerVersion: null,
      capabilities: null,
      publicKey: current.base64,
      publicKeyFingerprint: current.fingerprint,
      lastSeenAt: null,
      unpairedAt: null,
      issuedVerified: true,
      ...overrides,
    },
  });
}

describe('HostEntity.register', () => {
  it('raises the event that says a machine finished pairing', () => {
    const current = key();

    const registered = HostEntity.register({
      id: testId('host-1'),
      ownerUserId: testId('jordi'),
      name: 'Dev box',
      publicKey: current.base64,
      publicKeyFingerprint: current.fingerprint,
      pairingTokenId: 'token-1',
      issuedVerified: true,
    });

    expect(registered.domainEvents).toHaveLength(1);
    expect(registered.domainEvents[0]).toMatchObject({
      aggregateId: registered.id,
      ownerUserId: 'jordi',
      publicKeyFingerprint: current.fingerprint,
      pairingTokenId: 'token-1',
    });
  });

  it('is the key the machine presented, and the fingerprint of it', () => {
    const current = key();
    const registered = HostEntity.register({
      id: testId('host-1'),
      ownerUserId: testId('jordi'),
      name: 'Dev box',
      publicKey: current.base64,
      publicKeyFingerprint: current.fingerprint,
      pairingTokenId: 'token-1',
      issuedVerified: true,
    });

    expect(registered.id).toBe('host-1');
    expect(registered.publicKey).toBe(current.base64);
    expect(registered.hasFingerprint(current.fingerprint)).toBe(true);
    expect(registered.hasFingerprint('f'.repeat(64))).toBe(false);
  });
});

describe('unpair', () => {
  it('is idempotent, because both ends can do it', () => {
    const subject = host();
    const at = new Date('2026-09-19T12:00:00Z');

    subject.unpair(at);
    subject.unpair(new Date('2026-09-20T12:00:00Z'));

    expect(subject.unpairedAt).toEqual(at);
    // The timeline entry is dated by it (`HostRepository.save`).
    expect(subject.updatedAt).toEqual(at);
    expect(subject.isUnpaired).toBe(true);
  });

  it('raises HostUnpaired once, so the relay can close a link the host still holds', () => {
    const subject = host();

    subject.unpair(NOW);
    subject.unpair(NOW);

    const raised = subject.domainEvents.filter((event) => event instanceof HostUnpairedDomainEvent);
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ aggregateId: 'host-1', ownerUserId: 'jordi' });
  });
});

describe('invariants', () => {
  it('refuses a fingerprint that is not a SHA-256 digest', () => {
    expect(() => host({ publicKeyFingerprint: 'abc' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  it('refuses a host with no owner', () => {
    expect(() => host({ ownerUserId: testId('') })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
  });

  it('refuses an empty name, on create and on rename', () => {
    expect(() => host({ name: '' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
    expect(() => host().rename('  ', NOW)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
  });
});

describe('platformLabelOf', () => {
  it('puts the platform before a bare release', () => {
    expect(platformLabelOf('macos', '15.2')).toBe('macos 15.2');
    expect(platformLabelOf('ubuntu', '24.04')).toBe('ubuntu 24.04');
  });

  it('lets a distribution name that already says the platform stand alone', () => {
    expect(platformLabelOf('ubuntu', 'Ubuntu 24.04.4 LTS')).toBe('Ubuntu 24.04.4 LTS');
    expect(platformLabelOf('debian', 'Debian GNU/Linux 12 (bookworm)')).toBe(
      'Debian GNU/Linux 12 (bookworm)',
    );
  });

  it('is the platform alone when no release is known', () => {
    expect(platformLabelOf('linux', null)).toBe('linux');
    expect(platformLabelOf('linux', '')).toBe('linux');
  });
});
