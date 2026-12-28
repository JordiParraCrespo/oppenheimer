import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import { type HostFactsDto, hostFactsSchema } from '@oppenheimer/shared';
import type { RunnerCapability } from '@oppenheimer/shared/protocol';
import type { ListPage } from '../config/list-page';
import { toListPageResponse } from '../config/list-page.dto';
import { hostCursor } from './application/host-list-cursor.policy';
import { HostOrmEntity } from './database/host.orm-entity';
import type { HostMetadata } from './database/host-metadata.repository.port';
import { claudeAccountOf } from './domain/claude-accounts/host-claude-account.policy';
import {
  HostEntity,
  hostPlatformOf,
  platformLabelOf,
  type RegisterHostProps,
} from './domain/host.entity';
import { hostStartsCloud } from './domain/inventory/host-cloud.policy';
import { capabilitiesOf, inventoryFromFacts } from './domain/inventory/host-inventory.policy';
import type {
  HostInventory,
  HostNetwork,
  HostVitals,
  StoredHostInventory,
} from './domain/inventory/host-metadata.types';
import { installedToolsOf } from './domain/inventory/host-tools.policy';
import { hostStatusOf } from './domain/presence/host-status.policy';
import type { HostPageResponseDto } from './dtos/host.response.dto';
import { HostResponseDto } from './dtos/host.response.dto';
import { HostMetadataMapper } from './host-metadata.mapper';

/** What a runner sends when it registers, before anything has been read out of it. */
export interface HostRegistration {
  /** The id the redemption statement recorded for this host. */
  id: string;
  ownerUserId: string;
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
export class HostMapper implements Mapper<HostEntity, HostOrmEntity, HostResponseDto> {
  /**
   * The four facts worth a column of their own are pulled out — what the machine
   * calls itself, its platform, its architecture and the version of the runner
   * reporting them — and the whole inventory is kept on `capabilities` as it
   * arrived, because what a session wants to know about a host grows and a jsonb
   * column grows with it. The probed tools stay in there rather than becoming a
   * detected-agents column: an agent *is* a probed tool, and deriving the list
   * by name costs a filter and keeps one source for "what is installed".
   */
  toRegisterProps(registration: HostRegistration): RegisterHostProps {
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

  /**
   * What the machine is, as it paired, read off the facts the new aggregate
   * recorded: the inventory row starts at registration, so Settings describes
   * a host before its first link comes up. Narrowed once, through the same
   * schema registration validated; no channel yet — the heartbeat carries it.
   */
  toRegisterInventory(host: HostEntity): HostInventory | null {
    const facts = hostFactsSchema.safeParse(host.capabilities);
    return facts.success ? inventoryFromFacts(facts.data, null) : null;
  }

  toPersistence(entity: HostEntity): HostOrmEntity {
    const record = new HostOrmEntity();
    record.id = entity.id;
    record.ownerUserId = entity.ownerUserId;
    record.name = entity.name;
    record.hostname = entity.hostname;
    record.os = entity.os;
    record.arch = entity.arch;
    record.runnerVersion = entity.runnerVersion;
    record.capabilities = entity.capabilities;
    record.publicKey = entity.publicKey;
    record.publicKeyFingerprint = entity.publicKeyFingerprint;
    record.lastSeenAt = entity.lastSeenAt;
    record.unpairedAt = entity.unpairedAt;
    record.issuedVerified = entity.issuedVerified;
    record.version = entity.version;
    return record;
  }

  /**
   * What the machine is and when it was last seen come from the
   * side tables when they are loaded (`metadata`), and from the row's own
   * columns only for a read that did not load them. Those columns are the
   * expand step's leftovers: the heartbeat no longer writes them, and a later
   * migration drops them.
   */
  toDomain(record: HostOrmEntity, metadata?: HostMetadata): HostEntity {
    const inventory = metadata?.inventory ?? null;
    return HostEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      version: record.version,
      props: {
        ownerUserId: record.ownerUserId,
        name: record.name,
        hostname: inventory ? inventory.hostname : record.hostname,
        os: inventory ? platformLabelOf(inventory.platform, inventory.osVersion) : record.os,
        arch: inventory ? inventory.arch : record.arch,
        runnerVersion: inventory ? inventory.runnerVersion : record.runnerVersion,
        capabilities: inventory
          ? capabilitiesOf(inventory, metadata?.vitals ?? null)
          : record.capabilities,
        publicKey: record.publicKey,
        publicKeyFingerprint: record.publicKeyFingerprint,
        lastSeenAt: metadata ? (metadata.vitals?.lastSeenAt ?? null) : record.lastSeenAt,
        unpairedAt: record.unpairedAt,
        issuedVerified: record.issuedVerified,
      },
    });
  }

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
    dto.lastSeenAt = entity.lastSeenAt;
    dto.machine = view.inventory ? HostMetadataMapper.toMachineResponse(view.inventory) : null;
    dto.vitals = view.vitals ? HostMetadataMapper.toVitalsResponse(view.vitals) : null;
    dto.network = view.network ? HostMetadataMapper.toNetworkResponse(view.network) : null;
    dto.unpairedAt = entity.unpairedAt;
    dto.createdAt = entity.createdAt;
    dto.updatedAt = entity.updatedAt;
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
