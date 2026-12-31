import {
  ArgumentInvalidException,
  ArgumentNotProvidedException,
  type CreateVersionedEntityProps,
  VersionedAggregateRoot,
} from '@oppenheimer/backend-ddd/domain';
import type { HostFactsDto, HostId, UserId } from '@oppenheimer/shared';
import { HostRegisteredDomainEvent } from './events/host-registered.domain-event';
import { HostRenamedDomainEvent } from './events/host-renamed.domain-event';
import { HostUnpairedDomainEvent } from './events/host-unpaired.domain-event';
import type { HostTimelineEntry } from './inventory/host-metadata.types';

/** Whatever the runner last reported about the machine, stored as it arrived. */
export type HostCapabilities = Record<string, unknown>;

export interface HostProps {
  /** The person who paired it. A host never changes owner. */
  ownerUserId: UserId;
  name: string;
  hostname: string | null;
  os: string | null;
  arch: string | null;
  runnerVersion: string | null;
  /**
   * The inventory the runner sent: tools and their versions, the agents it
   * found, free disk. A hint for the console, never a gate — a session opens on
   * a machine with no `claude` and the install command appears in the terminal.
   */
  capabilities: HostCapabilities | null;
  /** Base64 of the raw Ed25519 public key, as the runner encodes it. */
  publicKey: string;
  /** SHA-256 of the raw public key, hex — the form shown beside a host. */
  publicKeyFingerprint: string;
  /**
   * Last heartbeat, read from `host_presence`. `online` is derived from it,
   * never stored, and nothing on this aggregate writes it: a heartbeat is
   * presence, not a change to the host.
   */
  lastSeenAt: Date | null;
  /** Set when the host is unpaired, from either end. The row is kept. */
  unpairedAt: Date | null;
  /**
   * Whether its owner's email was verified when the pairing token it spent
   * was minted (`HostPairingTokenProps.issuedVerified`). A password reset
   * unpairs the hosts that say `false`: they may have been paired by whoever
   * held the address before its owner proved it.
   */
  issuedVerified: boolean;
}

export interface RegisterHostProps {
  /** The id the redemption statement recorded (see `RedeemedPairingToken.redeemedHostId`). */
  id: HostId;
  ownerUserId: UserId;
  name: string;
  publicKey: string;
  publicKeyFingerprint: string;
  hostname?: string | null;
  os?: string | null;
  arch?: string | null;
  runnerVersion?: string | null;
  capabilities?: HostCapabilities | null;
  /** The token this host was paired with, recorded on the event. */
  pairingTokenId: string;
  /** Inherited from that token: what held when it was minted. */
  issuedVerified: boolean;
}

/**
 * `<platform> <osVersion>` when the runner knew the version — `macos 15.2` —
 * the platform alone otherwise. On Linux the runner reports the distribution's
 * own name as the version ("Ubuntu 24.04.4 LTS"), which already says the
 * platform, so it stands alone rather than read "ubuntu Ubuntu 24.04.4 LTS".
 */
export function platformLabelOf(platform: string, osVersion: string | null | undefined): string {
  if (!osVersion) return platform;
  return osVersion.toLowerCase().startsWith(platform.toLowerCase())
    ? osVersion
    : `${platform} ${osVersion}`;
}

export function hostPlatformOf(facts: HostFactsDto): string {
  return platformLabelOf(facts.platform, facts.osVersion);
}

const FINGERPRINT = /^[0-9a-f]{64}$/;

/**
 * A machine someone paired with this control plane.
 *
 * Its key is **a column on this row, not a child table**: every runner boot
 * verifies an assertion against this row, so a join would sit on the hottest
 * path in the system, and when rotation arrives on the link the retired key
 * is one more column beside it — two keys, never N.
 *
 * Versioned, because a person (rename, unpair) and the machine itself
 * (uninstall) write the same row: a write made on a copy someone has since
 * changed is refused rather than allowed to put the old `unpairedAt` back.
 */
export class HostEntity extends VersionedAggregateRoot<HostProps, HostId> {
  /** Rehydrate an existing host (used by the mapper). */
  static create(create: CreateVersionedEntityProps<HostProps, HostId>): HostEntity {
    return new HostEntity(create);
  }

  /** A machine that has just redeemed a pairing token. */
  static register(props: RegisterHostProps): HostEntity {
    const host = new HostEntity({
      id: props.id,
      props: {
        ownerUserId: props.ownerUserId,
        name: props.name,
        hostname: props.hostname ?? null,
        os: props.os ?? null,
        arch: props.arch ?? null,
        runnerVersion: props.runnerVersion ?? null,
        capabilities: props.capabilities ?? null,
        publicKey: props.publicKey,
        publicKeyFingerprint: props.publicKeyFingerprint,
        lastSeenAt: null,
        unpairedAt: null,
        issuedVerified: props.issuedVerified,
      },
    });

    host.addEvent(
      new HostRegisteredDomainEvent({
        aggregateId: host.id,
        ownerUserId: host.ownerUserId,
        publicKeyFingerprint: host.publicKeyFingerprint,
        pairingTokenId: props.pairingTokenId,
        name: host.name,
        hostname: host.hostname,
        os: host.os,
        reason: 'A machine finished pairing and can now be given work',
      }),
    );

    return host;
  }

  get ownerUserId(): UserId {
    return this.props.ownerUserId;
  }

  get name(): string {
    return this.props.name;
  }

  get hostname(): string | null {
    return this.props.hostname;
  }

  get os(): string | null {
    return this.props.os;
  }

  get arch(): string | null {
    return this.props.arch;
  }

  get runnerVersion(): string | null {
    return this.props.runnerVersion;
  }

  get capabilities(): HostCapabilities | null {
    return this.props.capabilities;
  }

  get publicKey(): string {
    return this.props.publicKey;
  }

  get publicKeyFingerprint(): string {
    return this.props.publicKeyFingerprint;
  }

  get lastSeenAt(): Date | null {
    return this.props.lastSeenAt;
  }

  get unpairedAt(): Date | null {
    return this.props.unpairedAt;
  }

  get issuedVerified(): boolean {
    return this.props.issuedVerified;
  }

  get isUnpaired(): boolean {
    return this.props.unpairedAt !== null;
  }

  hasFingerprint(fingerprint: string): boolean {
    return this.props.publicKeyFingerprint === fingerprint;
  }

  rename(name: string, now: Date): void {
    const from = this.props.name;
    if (from === name) return;
    this.props.name = name;
    this.setUpdatedAt(now);
    this.validate();
    this.addEvent(
      new HostRenamedDomainEvent({
        aggregateId: this.id,
        ownerUserId: this.props.ownerUserId,
        from,
        to: name,
        reason: 'A person renamed the host; its timeline records it',
      }),
    );
  }

  /**
   * Idempotent, because both ends can do it and neither knows whether the other
   * already did: the console unpairs a machine it no longer trusts, and the
   * machine itself says so when the runner is uninstalled.
   */
  unpair(now: Date, { wipe = false }: { wipe?: boolean } = {}): void {
    if (this.props.unpairedAt) return;
    this.props.unpairedAt = now;
    this.setUpdatedAt(now);
    this.validate();
    this.addEvent(
      new HostUnpairedDomainEvent({
        aggregateId: this.id,
        ownerUserId: this.ownerUserId,
        wipe,
        reason: 'The machine is no longer a host; a link it holds must close',
      }),
    );
  }

  /**
   * The timeline entries this host's unsaved changes stand for, read off the
   * events it raised and written in the same transaction as the change. So the
   * timeline is a projection of what the aggregate did, and a redelivered
   * outbox event can never append it twice.
   */
  timelineEntries(): HostTimelineEntry[] {
    return this.domainEvents.flatMap((event): HostTimelineEntry[] => {
      if (event instanceof HostRegisteredDomainEvent) {
        return [
          {
            kind: 'paired',
            payload: {
              name: event.name,
              hostname: event.hostname,
              os: event.os,
              fingerprint: event.publicKeyFingerprint,
            },
          },
        ];
      }
      if (event instanceof HostRenamedDomainEvent) {
        return [{ kind: 'renamed', payload: { from: event.from, to: event.to } }];
      }
      if (event instanceof HostUnpairedDomainEvent) {
        return [{ kind: 'unpaired', payload: {} }];
      }
      return [];
    });
  }

  public validate(): void {
    if (!this.props.ownerUserId?.trim()) {
      throw new ArgumentNotProvidedException('A host must have an owner');
    }
    if (!this.props.name?.trim()) {
      throw new ArgumentNotProvidedException('A host name cannot be empty');
    }
    if (!this.props.publicKey?.trim()) {
      throw new ArgumentNotProvidedException('A host must have a public key');
    }
    if (!FINGERPRINT.test(this.props.publicKeyFingerprint)) {
      throw new ArgumentInvalidException(
        'A host key fingerprint is the SHA-256 of the raw key, as 64 hex characters',
      );
    }
  }
}
