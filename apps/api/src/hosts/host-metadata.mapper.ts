import type { HostPlatform, HostToolDto } from '@oppenheimer/shared';
import type { HostEventOrmEntity } from './database/host-event.orm-entity';
import type { HostInventoryOrmEntity } from './database/host-inventory.orm-entity';
import type { HostNetworkOrmEntity } from './database/host-network.orm-entity';
import type { HostPresenceOrmEntity } from './database/host-presence.orm-entity';
import type {
  HostNetwork,
  HostTimelineKind,
  HostVitals,
  StoredHostInventory,
  StoredHostTimelineEntry,
} from './domain/inventory/host-metadata.types';
import type {
  HostMachineResponseDto,
  HostNetworkResponseDto,
  HostTimelineEntryResponseDto,
  HostVitalsResponseDto,
} from './dtos/host-metadata.response.dto';

/**
 * A host's side tables across the boundary: the `host_inventory`,
 * `host_presence`, `host_network` and `host_event` rows as
 * `HostMetadataRepository` reads them, and what each answers on the wire.
 * `HostMapper` keeps the host's own row and places these in its response.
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

  static toMachineResponse(inventory: StoredHostInventory): HostMachineResponseDto {
    return {
      osName: inventory.osName,
      kernelVersion: inventory.kernelVersion,
      cpuModel: inventory.cpuModel,
      cpuCount: inventory.cpuCount,
      memoryTotalBytes: inventory.memoryTotalBytes,
      diskTotalBytes: inventory.diskTotalBytes,
      virtualization: inventory.virtualization,
      cloudProvider: inventory.cloudProvider,
      timezone: inventory.timezone,
      bootedAt: inventory.bootedAt,
      channel: inventory.channel,
      serviceManager: inventory.serviceManager,
      changedAt: inventory.changedAt,
    };
  }

  static toVitalsResponse(vitals: HostVitals): HostVitalsResponseDto {
    return {
      connectedAt: vitals.connectedAt,
      roundTripMillis: vitals.roundTripMillis,
      loadAverage: vitals.loadAverage,
      memoryAvailableBytes: vitals.memoryAvailableBytes,
      diskFreeBytes: vitals.diskFreeBytes,
    };
  }

  static toNetworkResponse(network: HostNetwork): HostNetworkResponseDto {
    return {
      ip: network.ip,
      countryCode: network.countryCode,
      region: network.region,
      city: network.city,
      asn: network.asn,
      asnOrg: network.asnOrg,
      firstSeenAt: network.firstSeenAt,
      lastSeenAt: network.lastSeenAt,
    };
  }

  static toTimelineResponse(entry: StoredHostTimelineEntry): HostTimelineEntryResponseDto {
    return {
      id: entry.id,
      kind: entry.kind,
      payload: entry.payload,
      occurredAt: entry.occurredAt,
    };
  }
}

/** `bigint` and `numeric` arrive from `pg` as strings; every byte count here is below 2^53. */
function toNumber(value: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
