import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { HostAccessPort } from '../application/access/host-access.port';
import { type HostAssertionPort } from '../application/credentials/host-assertion.port';
import type { HostKeyPort } from '../application/credentials/host-key.port';
import type { HostDiagnosisPort } from '../application/diagnosis/host-diagnosis.port';
import type { HostVitalsPort } from '../application/presence/host-vitals.port';
import type { HostRepositoryPort } from '../database/host.repository.port';
import type { HostMetadataRepositoryPort } from '../database/host-metadata.repository.port';
import { type HostPairingTokenRepositoryPort } from '../database/host-pairing-token.repository.port';

/**
 * The hosts module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type HostRepositoryFake = PortFake<HostRepositoryPort>;

export function hostRepositoryFake(answers: Partial<HostRepositoryPort> = {}): HostRepositoryFake {
  const fake = fakeOf<HostRepositoryPort>('HostRepositoryPort');
  return fake.track({
    findAllWithPresence: vi.fn(
      answers.findAllWithPresence ?? fake.unexpected('findAllWithPresence'),
    ),
    findOneByIdWithPresence: vi.fn(
      answers.findOneByIdWithPresence ?? fake.unexpected('findOneByIdWithPresence'),
    ),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findOneByIdForMachine: vi.fn(
      answers.findOneByIdForMachine ?? fake.unexpected('findOneByIdForMachine'),
    ),
    findOwnedBySystem: vi.fn(answers.findOwnedBySystem ?? fake.unexpected('findOwnedBySystem')),
    findPairedWithInventoryForMachine: vi.fn(
      answers.findPairedWithInventoryForMachine ??
        fake.unexpected('findPairedWithInventoryForMachine'),
    ),
    findPairedIssuedUnverifiedBySystem: vi.fn(
      answers.findPairedIssuedUnverifiedBySystem ??
        fake.unexpected('findPairedIssuedUnverifiedBySystem'),
    ),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    redeemAndRegister: vi.fn(answers.redeemAndRegister ?? fake.unexpected('redeemAndRegister')),
    findPageWithPresence: vi.fn(
      answers.findPageWithPresence ?? fake.unexpected('findPageWithPresence'),
    ),
  });
}

export type HostMetadataRepositoryFake = PortFake<HostMetadataRepositoryPort>;

export function hostMetadataRepositoryFake(
  answers: Partial<HostMetadataRepositoryPort> = {},
): HostMetadataRepositoryFake {
  const fake = fakeOf<HostMetadataRepositoryPort>('HostMetadataRepositoryPort');
  return fake.track({
    findForHosts: vi.fn(answers.findForHosts ?? fake.unexpected('findForHosts')),
    recordVitalsIfPaired: vi.fn(
      answers.recordVitalsIfPaired ?? fake.unexpected('recordVitalsIfPaired'),
    ),
    recordInventory: vi.fn(answers.recordInventory ?? fake.unexpected('recordInventory')),
    recordNetwork: vi.fn(answers.recordNetwork ?? fake.unexpected('recordNetwork')),
    findTimeline: vi.fn(answers.findTimeline ?? fake.unexpected('findTimeline')),
    deleteNetworksUnseenSince: vi.fn(
      answers.deleteNetworksUnseenSince ?? fake.unexpected('deleteNetworksUnseenSince'),
    ),
    clearTimelineAddressesUnseenSince: vi.fn(
      answers.clearTimelineAddressesUnseenSince ??
        fake.unexpected('clearTimelineAddressesUnseenSince'),
    ),
    deleteTimelineBefore: vi.fn(
      answers.deleteTimelineBefore ?? fake.unexpected('deleteTimelineBefore'),
    ),
  });
}

export type HostKeyFake = PortFake<HostKeyPort>;

export function hostKeyFake(answers: Partial<HostKeyPort> = {}): HostKeyFake {
  const fake = fakeOf<HostKeyPort>('HostKeyPort');
  return fake.track({
    publicKeyOf: vi.fn(answers.publicKeyOf ?? fake.unexpected('publicKeyOf')),
    sealFor: vi.fn(answers.sealFor ?? fake.unexpected('sealFor')),
  });
}

export type HostAccessFake = PortFake<HostAccessPort>;

export function hostAccessFake(answers: Partial<HostAccessPort> = {}): HostAccessFake {
  const fake = fakeOf<HostAccessPort>('HostAccessPort');
  return fake.track({
    assertUsable: vi.fn(answers.assertUsable ?? fake.unexpected('assertUsable')),
    isRemoved: vi.fn(answers.isRemoved ?? fake.unexpected('isRemoved')),
  });
}

export type HostPairingTokenRepositoryFake = PortFake<HostPairingTokenRepositoryPort>;

export function hostPairingTokenRepositoryFake(
  answers: Partial<HostPairingTokenRepositoryPort> = {},
): HostPairingTokenRepositoryFake {
  const fake = fakeOf<HostPairingTokenRepositoryPort>('HostPairingTokenRepositoryPort');
  return fake.track({
    revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findOneByHash: vi.fn(answers.findOneByHash ?? fake.unexpected('findOneByHash')),
    insertWithinCap: vi.fn(answers.insertWithinCap ?? fake.unexpected('insertWithinCap')),
    revokeUnspentIssuedUnverified: vi.fn(
      answers.revokeUnspentIssuedUnverified ?? fake.unexpected('revokeUnspentIssuedUnverified'),
    ),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
  });
}

export type HostAssertionFake = PortFake<HostAssertionPort>;

export function hostAssertionFake(answers: Partial<HostAssertionPort> = {}): HostAssertionFake {
  const fake = fakeOf<HostAssertionPort>('HostAssertionPort');
  return fake.track({
    recognises: vi.fn(answers.recognises ?? fake.unexpected('recognises')),
    verify: vi.fn(answers.verify ?? fake.unexpected('verify')),
  });
}

export type HostVitalsFake = PortFake<HostVitalsPort>;

export function hostVitalsFake(answers: Partial<HostVitalsPort> = {}): HostVitalsFake {
  const fake = fakeOf<HostVitalsPort>('HostVitalsPort');
  return fake.track({
    lastFreeDisk: vi.fn(answers.lastFreeDisk ?? fake.unexpected('lastFreeDisk')),
  });
}

export type HostDiagnosisFake = PortFake<HostDiagnosisPort>;

export function hostDiagnosisFake(answers: Partial<HostDiagnosisPort> = {}): HostDiagnosisFake {
  const fake = fakeOf<HostDiagnosisPort>('HostDiagnosisPort');
  return fake.track({
    diagnose: vi.fn(answers.diagnose ?? fake.unexpected('diagnose')),
  });
}
