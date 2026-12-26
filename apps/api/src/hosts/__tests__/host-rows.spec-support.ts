import type { CredentialOwner } from '../../auth/domain/scope-context.types';
import type { HostPresence } from '../database/host.repository.port';
import { HostEntity, type HostProps } from '../domain/host.entity';

/** A fixed past, so two hosts built the same way are equal. */
const PAIRED_AT = new Date('2026-09-01T10:00:00.000Z');

/** A host somebody paired that has reported nothing yet. */
export function pairedHost(id: string, props: Partial<HostProps> = {}): HostEntity {
  return HostEntity.create({
    id,
    createdAt: PAIRED_AT,
    updatedAt: PAIRED_AT,
    props: {
      ownerUserId: 'owner-1',
      name: 'Dev box',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities: null,
      publicKey: 'cHVibGljLWtleQ==',
      publicKeyFingerprint: 'a'.repeat(64),
      lastSeenAt: null,
      unpairedAt: null,
      issuedVerified: true,
      ...props,
    },
  });
}

/** That host as a listing reads it, with no metadata reported. */
export function presenceOf(id: string, online = true): HostPresence {
  return { host: pairedHost(id), online, inventory: null, vitals: null, network: null };
}

/** The account behind a host or a ticket, in good standing. */
export function activeOwner(overrides: Partial<CredentialOwner> = {}): CredentialOwner {
  return {
    id: 'owner-1',
    email: 'jordi@example.com',
    firstName: 'Jordi',
    lastName: 'Owner',
    role: 'user',
    isActive: true,
    emailVerified: true,
    ...overrides,
  };
}
