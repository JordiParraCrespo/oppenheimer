import type { HostId } from '@oppenheimer/shared';
import { type HostFactsDto, type UserId } from '@oppenheimer/shared';
import { hostPlatformOf, type RegisterHostProps } from './host.entity';

/** What a runner sends when it registers, before anything has been read out of it. */
export interface HostRegistration {
  /** The id the redemption statement recorded for this host. */
  id: HostId;
  ownerUserId: UserId;
  /** The name the token carried, or the one the runner detected. */
  name: string;
  publicKey: string;
  publicKeyFingerprint: string;
  /** The machine's facts, already validated (see `RegisterHostCommand.facts`). */
  facts: HostFactsDto | undefined;
  pairingTokenId: string;
  /** The spent token's `issuedVerified`. */
  issuedVerified: boolean;
}

/**
 * The four facts worth a column of their own are pulled out — what the machine
 * calls itself, its platform, its architecture and the version of the runner
 * reporting them — and the whole inventory is kept on `capabilities` as it
 * arrived, because what a session wants to know about a host grows and a jsonb
 * column grows with it. The probed tools stay in there rather than becoming a
 * detected-agents column: an agent *is* a probed tool, and deriving the list
 * by name costs a filter and keeps one source for "what is installed".
 */
export function registerPropsOf(registration: HostRegistration): RegisterHostProps {
  const facts = registration.facts;
  return {
    id: registration.id,
    ownerUserId: registration.ownerUserId,
    name: registration.name,
    publicKey: registration.publicKey,
    publicKeyFingerprint: registration.publicKeyFingerprint,
    hostname: facts?.hostname ?? null,
    os: facts ? hostPlatformOf(facts) : null,
    arch: facts?.arch ?? null,
    runnerVersion: facts?.runnerVersion ?? null,
    capabilities: facts ? { ...facts } : null,
    pairingTokenId: registration.pairingTokenId,
    issuedVerified: registration.issuedVerified,
  };
}
