import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { hostFactsSchema } from '@oppenheimer/shared';
import { HostEntity, platformLabelOf } from '../domain/host.entity';
import { capabilitiesOf, inventoryFromFacts } from '../domain/inventory/host-inventory.policy';
import type { HostInventory } from '../domain/inventory/host-metadata.types';
import { HostOrmEntity } from './host.orm-entity';
import type { HostMetadata } from './host-metadata.repository.port';

@Injectable()
export class HostMapper implements PersistenceMapper<HostEntity, HostOrmEntity> {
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
    record.updatedAt = entity.updatedAt;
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
}
