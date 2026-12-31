import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { HostEntity } from '../domain/host.entity';

const NOW = new Date('2026-12-01T10:00:00Z');

function host() {
  return HostEntity.create({
    id: testId('host-1'),
    props: {
      ownerUserId: testId('jordi'),
      name: 'optimus',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities: null,
      publicKey: 'a'.repeat(44),
      publicKeyFingerprint: 'f'.repeat(64),
      lastSeenAt: null,
      unpairedAt: null,
      issuedVerified: true,
    },
  });
}

describe('HostEntity timeline', () => {
  it('projects a rename and an unpair onto the timeline, from the aggregate’s own events', () => {
    const renamed = host();
    renamed.rename('build-02', NOW);
    renamed.unpair(NOW);
    expect(renamed.timelineEntries()).toEqual([
      { kind: 'renamed', payload: { from: 'optimus', to: 'build-02' } },
      { kind: 'unpaired', payload: {} },
    ]);
  });

  it('writes nothing for a rename to the same name', () => {
    const same = host();
    same.rename('optimus', NOW);
    expect(same.timelineEntries()).toEqual([]);
  });

  it('describes the machine as it paired', () => {
    const paired = HostEntity.register({
      id: testId('host-1'),
      ownerUserId: testId('jordi'),
      name: 'optimus',
      publicKey: 'a'.repeat(44),
      publicKeyFingerprint: 'f'.repeat(64),
      hostname: 'optimus.local',
      os: 'ubuntu 24.04',
      pairingTokenId: 'token-1',
      issuedVerified: true,
    });
    expect(paired.timelineEntries()).toEqual([
      {
        kind: 'paired',
        payload: {
          name: 'optimus',
          hostname: 'optimus.local',
          os: 'ubuntu 24.04',
          fingerprint: 'f'.repeat(64),
        },
      },
    ]);
  });
});
