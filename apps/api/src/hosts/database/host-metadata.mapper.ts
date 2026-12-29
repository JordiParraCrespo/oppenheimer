import type { HostPlatform, HostToolDto } from '@oppenheimer/shared';
import type {
  HostNetwork,
  HostTimelineKind,
  HostVitals,
  StoredHostInventory,
  StoredHostTimelineEntry,
} from '../domain/inventory/host-metadata.types';
import type { HostEventOrmEntity } from './host-event.orm-entity';
import type { HostInventoryOrmEntity } from './host-inventory.orm-entity';
import type { HostNetworkOrmEntity } from './host-network.orm-entity';
import type { HostPresenceOrmEntity } from './host-presence.orm-entity';

/** `bigint` and `numeric` arrive from `pg` as strings; every byte count here is below 2^53. */
function toNumber(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * A host's side tables: the `host_inventory`,
 * `host_presence`, `host_network` and `host_event` rows as
 * `HostMetadataRepository` reads them. `HostMapper` keeps the host's own row.
 */
export class HostMetadataMapper {
  static inventoryToDomain(row: HostInventoryOrmEntity): StoredHostInventory {
    return {
      factsHash: row.factsHash,
      platform: row.platform as HostPlatform,
      osName: row.osName,
      osVersion: row.osVersion,
      kernelVersion: row.kernelVersion,
      arch: row.arch,
      hostname: row.hostname,
      cpuModel: row.cpuModel,
      cpuCount: row.cpuCount,
      memoryTotalBytes: toNumber(row.memoryTotalBytes),
      diskTotalBytes: toNumber(row.diskTotalBytes),
      virtualization: row.virtualization,
      cloudProvider: row.cloudProvider,
      timezone: row.timezone,
      bootedAt: row.bootedAt,
      runnerVersion: row.runnerVersion,
      channel: row.channel,
      serviceManager: row.serviceManager,
      tools: (row.tools ?? []) as HostToolDto[],
      facts: row.facts ?? {},
      changedAt: row.changedAt,
    };
  }

  static vitalsToDomain(row: HostPresenceOrmEntity): HostVitals {
    return {
      lastSeenAt: row.lastSeenAt,
      connectedAt: row.connectedAt,
      roundTripMillis: row.roundTripMillis,
      loadAverage: toNumber(row.loadAverage),
      memoryAvailableBytes: toNumber(row.memoryAvailableBytes),
      diskFreeBytes: toNumber(row.diskFreeBytes),
    };
  }

  static networkToDomain(row: HostNetworkOrmEntity): HostNetwork {
    return {
      id: row.id,
      ip: row.ip,
      countryCode: row.countryCode,
      region: row.region,
      city: row.city,
      asn: row.asn,
      asnOrg: row.asnOrg,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
    };
  }

  static timelineToDomain(row: HostEventOrmEntity): StoredHostTimelineEntry {
    return {
      id: String(row.id),
      kind: row.kind as HostTimelineKind,
      payload: row.payload ?? {},
      occurredAt: row.occurredAt,
    };
  }
}
