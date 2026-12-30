import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { RunnerCapability } from '@oppenheimer/shared/protocol';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { hostCursor } from '../application/host-list-cursor.policy';
import { claudeAccountOf } from '../domain/claude-accounts/host-claude-account.policy';
import type { HostEntity } from '../domain/host.entity';
import { hostStartsCloud } from '../domain/inventory/host-cloud.policy';
import type {
  HostNetwork,
  HostVitals,
  StoredHostInventory,
} from '../domain/inventory/host-metadata.types';
import { installedToolsOf } from '../domain/inventory/host-tools.policy';
import { hostStatusOf } from '../domain/presence/host-status.policy';
import type { HostPageResponseDto } from './host.response.dto';
import { HostResponseDto } from './host.response.dto';
import { HostMetadataResponseMapper } from './host-metadata-response.mapper';

/** What a read knows about a host beyond its row. Absent reads as offline with nothing running. */
export interface HostResponseView {
  online?: boolean;
  runningSessions?: number;
  liveCapabilities?: readonly RunnerCapability[] | null;
  inventory?: StoredHostInventory | null;
  vitals?: HostVitals | null;
  network?: HostNetwork | null;
}

@Injectable()
export class HostResponseMapper implements ResponseMapper<HostEntity, HostResponseDto> {
  /**
   * `online` is never derived here: the read query computes it in the database
   * (see `HostPresence`). The running session count belongs to the module that
   * owns sessions. Both arrive as the `view`, and `status` is read off the three.
   *
   * The public key itself stays on the server. What identifies a machine to a
   * person is its fingerprint, and that is what the console shows.
   */
  toResponse(entity: HostEntity, view: HostResponseView = {}): HostResponseDto {
    const online = view.online ?? false;
    const runningSessions = view.runningSessions ?? 0;
    const dto = new HostResponseDto();
    dto.id = entity.id;
    dto.ownerUserId = entity.ownerUserId;
    dto.name = entity.name;
    dto.hostname = entity.hostname;
    dto.os = entity.os;
    dto.arch = entity.arch;
    dto.runnerVersion = entity.runnerVersion;
    dto.capabilities = entity.capabilities;
    dto.publicKeyFingerprint = entity.publicKeyFingerprint;
    dto.online = online;
    dto.status = hostStatusOf({ unpaired: entity.isUnpaired, online, runningSessions });
    dto.runningSessionCount = runningSessions;
    const reach = {
      online: online && !entity.isUnpaired,
      liveCapabilities: view.liveCapabilities ?? null,
      installedTools: installedToolsOf(entity.capabilities),
    };
    dto.startsCloudSessions = hostStartsCloud(reach, 'claude-code');
    dto.startsCodexCloudSessions = hostStartsCloud(reach, 'codex');
    dto.startsAntigravityCloudSessions = hostStartsCloud(reach, 'antigravity');
    dto.claudeAccount = claudeAccountOf(entity.capabilities);
    dto.lastSeenAt = entity.lastSeenAt?.toISOString() ?? null;
    dto.machine = view.inventory
      ? HostMetadataResponseMapper.toMachineResponse(view.inventory)
      : null;
    dto.vitals = view.vitals ? HostMetadataResponseMapper.toVitalsResponse(view.vitals) : null;
    dto.network = view.network ? HostMetadataResponseMapper.toNetworkResponse(view.network) : null;
    dto.unpairedAt = entity.unpairedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(
    page: ListPage<HostResponseView & { host: HostEntity }>,
    limit: number,
  ): HostPageResponseDto {
    return toListPageResponse(page, limit, hostCursor.encode, (row) =>
      this.toResponse(row.host, row),
    );
  }
}
