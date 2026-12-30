import type {
  HostNetwork,
  HostVitals,
  StoredHostInventory,
  StoredHostTimelineEntry,
} from '../domain/inventory/host-metadata.types';
import type {
  HostMachineResponseDto,
  HostNetworkResponseDto,
  HostTimelineEntryResponseDto,
  HostVitalsResponseDto,
} from './host-metadata.response.dto';

/** What a host's side tables answer on the wire; `HostResponseMapper` places these in the host's own response. */
export class HostMetadataResponseMapper {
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
      bootedAt: inventory.bootedAt?.toISOString() ?? null,
      channel: inventory.channel,
      serviceManager: inventory.serviceManager,
      changedAt: inventory.changedAt.toISOString(),
    };
  }

  static toVitalsResponse(vitals: HostVitals): HostVitalsResponseDto {
    return {
      connectedAt: vitals.connectedAt?.toISOString() ?? null,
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
      firstSeenAt: network.firstSeenAt.toISOString(),
      lastSeenAt: network.lastSeenAt.toISOString(),
    };
  }

  static toTimelineResponse(entry: StoredHostTimelineEntry): HostTimelineEntryResponseDto {
    return {
      id: entry.id,
      kind: entry.kind,
      payload: entry.payload,
      occurredAt: entry.occurredAt.toISOString(),
    };
  }
}
