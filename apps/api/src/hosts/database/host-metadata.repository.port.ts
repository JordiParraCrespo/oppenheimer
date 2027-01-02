import type { DomainEvent } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type {
  HostInventory,
  HostNetwork,
  HostTimelineEntry,
  HostVitals,
  StoredHostInventory,
  StoredHostTimelineEntry,
  TimelineCursor,
} from '../domain/inventory/host-metadata.types';

/** What the side tables hold for one host, read together. */
export interface HostMetadata {
  inventory: StoredHostInventory | null;
  vitals: HostVitals | null;
  network: HostNetwork | null;
  /** `lastSeenAt` inside the online window, judged by the database's clock. */
  online: boolean;
}

/** What a hello or a heartbeat reports live. Absent means "not reported this time". */
export interface VitalsReport {
  connectedAt?: Date;
  roundTripMillis?: number | null;
  loadAverage?: number | null;
  memoryAvailableBytes?: number | null;
  diskFreeBytes?: number | null;
}

/** A public address as the API saw it, with what the IP database says about it. */
export interface NetworkObservation {
  ip: string;
  countryCode: string | null;
  region: string | null;
  city: string | null;
  asn: number | null;
  asnOrg: string | null;
}

export interface RecordedNetwork {
  network: HostNetwork;
  /** The network the host was on before, when this connect moved it; null otherwise. */
  movedFrom: HostNetwork | null;
}

export interface TimelinePage {
  entries: StoredHostTimelineEntry[];
  /** Where the next (older) page starts, or null at the end. */
  next: TimelineCursor | null;
}

/**
 * Port for a host's metadata: `host_inventory`, `host_presence`, `host_network`
 * and `host_event`.
 *
 * None of these reads takes an access scope. Every caller already holds a host
 * it loaded under one — a person's list, a machine proving itself on the link —
 * and passes its id, which is the whole authorization.
 */
export interface HostMetadataRepositoryPort {
  /** Inventory, vitals, network and presence for each host; three primary-key reads in all. */
  findForHosts(hostIds: readonly HostId[]): Promise<Map<string, HostMetadata>>;
  /**
   * One narrow upsert per heartbeat, for a host that is still paired, in one
   * statement. Values not reported keep what is on file. `false` when the host
   * is unpaired or unknown, and then no presence was written. A report that opens a
   * link first dates the network the host was on by its last heartbeat before it.
   */
  recordVitalsIfPaired(hostId: HostId, report: VitalsReport, at: Date): Promise<boolean>;
  /**
   * Write the inventory only when it changed — the hash, or a newly reported
   * channel — and append what changed to the timeline in the same transaction.
   * Returns the entries appended; empty on the common, unchanged path.
   */
  recordInventory(hostId: HostId, inventory: HostInventory, at: Date): Promise<HostTimelineEntry[]>;
  /**
   * Record the address a link came from, make it the host's current network,
   * and append `network_changed` when that moved the host. `eventsFor` names
   * the domain events a move owes — the new-network notice — and they are
   * staged on the outbox in the same transaction, so a move and its email
   * commit together or not at all. `None`, and nothing written, once the host is
   * unpaired: a network made current then would never leave with retention.
   */
  recordNetwork(
    hostId: HostId,
    observation: NetworkObservation,
    at: Date,
    eventsFor?: (movedFrom: HostNetwork, network: HostNetwork) => DomainEvent[],
  ): Promise<Option<RecordedNetwork>>;
  /** A host's timeline, newest first, keyset-paginated. */
  findTimeline(hostId: HostId, before: TimelineCursor | null, limit: number): Promise<TimelinePage>;
  /** Retention, one batch per call: networks unseen since `cutoff` and current for no host. */
  deleteNetworksUnseenSince(cutoff: Date, batch: number): Promise<number>;
  /**
   * Retention, one batch per call: the addresses in timeline entries that their host
   * was last seen on before `cutoff`. The entries stay, with the place and the
   * operator; answers how many entries changed.
   */
  clearTimelineAddressesUnseenSince(cutoff: Date, batch: number): Promise<number>;
  /** Retention, one batch per call: timeline entries that occurred before `cutoff`. */
  deleteTimelineBefore(cutoff: Date, batch: number): Promise<number>;
}
