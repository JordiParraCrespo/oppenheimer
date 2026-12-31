import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { newId, OutboxService, writeVersioned } from '@oppenheimer/backend-ddd';
import type { HostId, UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { HostEntity } from '../domain/host.entity';
import { HostResource } from '../hosts.resource';
import { HostMapper } from './host.mapper';
import { HostOrmEntity } from './host.orm-entity';
import {
  type HostPresence,
  type HostRepositoryPort,
  type RedeemAndRegisterInput,
  type RedeemedPairingToken,
} from './host.repository.port';
import { HostMetadataRepository } from './host-metadata.repository';
import { HostPairingTokenOrmEntity } from './host-pairing-token.orm-entity';

const HOSTS_ORDER = byInstant('host', 'DESC');

/**
 * Note what is absent from the reads: no owner test and no tenant filter.
 * Extending `ScopedRepositoryBase` and naming `HostResource` is the whole of it —
 * and because that resource declares no organization key, the generated
 * predicate is `own OR granted` with no tenant clause in front of it, which is
 * exactly what a person-owned row wants.
 */
@Injectable()
export class HostRepository
  extends ScopedRepositoryBase<HostOrmEntity>
  implements HostRepositoryPort
{
  protected readonly resource = HostResource;
  protected readonly alias = 'host';

  constructor(
    @InjectRepository(HostOrmEntity)
    protected readonly repository: Repository<HostOrmEntity>,
    private readonly mapper: HostMapper,
    private readonly outbox: OutboxService,
    private readonly metadata: HostMetadataRepository,
  ) {
    super();
  }

  async findAllWithPresence(
    scope: AccessScope,
    options: { includeUnpaired?: boolean } = {},
  ): Promise<HostPresence[]> {
    const query = this.scopedQuery(scope).orderBy('host.createdAt', 'DESC');
    if (!options.includeUnpaired) query.andWhere('host.unpairedAt IS NULL');
    return this.withMetadata(await query.getMany());
  }

  async findPageWithPresence(
    scope: AccessScope,
    options: { includeUnpaired: boolean },
    page: ListPageRequest,
  ): Promise<ListPage<HostPresence>> {
    const query = this.scopedQuery(scope);
    if (!options.includeUnpaired) query.andWhere('host.unpairedAt IS NULL');
    const found = await readListPage(query, HOSTS_ORDER, page, (record) => record);
    // The page's hosts and no others: presence, inventory and network cost what is shown.
    return { ...found, items: await this.withMetadata(found.items) };
  }

  async findOneByIdWithPresence(scope: AccessScope, id: string): Promise<Option<HostPresence>> {
    const record = await this.scopedQuery(scope).andWhere('host.id = :id', { id }).getOne();
    if (!record) return None;
    const [presence] = await this.withMetadata([record]);
    return Some(presence);
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<HostEntity>> {
    const record = await this.scopedQuery(scope).andWhere('host.id = :id', { id }).getOne();
    if (!record) return None;
    const [presence] = await this.withMetadata([record]);
    return Some(presence.host);
  }

  async findOneByIdForMachine(id: string): Promise<Option<HostEntity>> {
    const record = await this.unscopedQuery(
      'a host proves its own identity with a signature or the secret it paired with; there is no person on the request to scope by',
    )
      .where('host.id = :id', { id })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOwnedBySystem(ownerUserId: UserId): Promise<HostEntity[]> {
    const records = await this.unscopedQuery(
      'deleting an account lets go of every machine it owns; the account is the scope',
    )
      .where('host.ownerUserId = :ownerUserId', { ownerUserId })
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findPairedWithInventoryForMachine(
    hostId: HostId,
    ownerUserId: UserId,
  ): Promise<HostEntity[]> {
    const records = await this.unscopedQuery(
      'a session the control plane launched is sent a message from its own host or its launcher’s; there is no person on the request to scope by',
    )
      .where('(host.id = :hostId OR host.ownerUserId = :ownerUserId)', { hostId, ownerUserId })
      .andWhere('host.unpairedAt IS NULL')
      .getMany();
    return (await this.withMetadata(records)).map((presence) => presence.host);
  }

  async findPairedIssuedUnverifiedBySystem(
    ownerUserId: UserId,
    mintedUpTo: Date,
  ): Promise<HostEntity[]> {
    const records = await this.unscopedQuery(
      'a password reset takes back the machines the account paired before its address was proven; the account is the scope',
    )
      .leftJoin(HostPairingTokenOrmEntity, 'token', 'token.redeemedHostId = host.id')
      .where('host.ownerUserId = :ownerUserId', { ownerUserId })
      .andWhere('host.unpairedAt IS NULL')
      .andWhere('host.issuedVerified = false')
      .andWhere('COALESCE(token.createdAt, host.createdAt) <= :mintedUpTo', { mintedUpTo })
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  /**
   * The row, the outbox entries its events owe, and the timeline entries they
   * stand for, in one transaction. An unpaired host's current network stops
   * being current in the same breath, so the network retention can reach it.
   *
   * The row is written only at the version it was loaded at
   * (`writeVersioned`); a copy someone has written since throws
   * `VersionConflictException`, and the timeline entries and events go with
   * the rolled-back transaction.
   */
  async save(entity: HostEntity): Promise<HostEntity> {
    const entries = entity.timelineEntries();
    await this.outbox.writeWithEvents([entity], async (manager) => {
      await writeVersioned(manager, HostOrmEntity, entity, this.mapper.toPersistence(entity));
      await this.metadata.insertTimeline(manager, entity.id, entries, entity.updatedAt);
      if (entries.some((entry) => entry.kind === 'unpaired')) {
        await this.metadata.clearCurrentNetwork(manager, entity.id);
      }
    });
    entity.markVersionWritten();
    return entity;
  }

  /**
   * `redeemedHostId` is written by the same statement, so a lost response is not a
   * lost host: the retry finds the token spent, matches its fingerprint, and gets the
   * existing host.
   *
   * `OutboxService.transaction`, not `writeWithEvents`, which skips the explicit
   * transaction when an aggregate carries no events: these two writes must commit
   * together, so the events are staged in this method's transaction and the relay is
   * woken after commit.
   */
  async redeemAndRegister(input: RedeemAndRegisterInput): Promise<Option<HostEntity>> {
    const hostId = newId<HostId>();

    const registered = await this.outbox.transaction(async (manager) => {
      // TypeORM answers an `UPDATE … RETURNING` with `[rows, affectedCount]`,
      // not with the rows alone — reading it as an array of rows would make
      // every redemption look successful.
      const [burned] = (await manager.query(
        `UPDATE "host_pairing_token"
            SET "redeemedAt" = $2, "redeemedHostId" = $3, "redeemedFromIp" = $4, "updatedAt" = $2
          WHERE "tokenHash" = $1
            AND "redeemedAt" IS NULL
            AND "revokedAt" IS NULL
            AND "expiresAt" > $2
        RETURNING "id", "ownerUserId", "intendedName", "issuedVerified"`,
        [input.tokenHash, input.now, hostId, input.redeemedFromIp],
      )) as [RedeemedPairingToken[], number];

      if (burned.length === 0) return null;

      const host = input.host({ ...burned[0], redeemedHostId: hostId });
      const record = this.mapper.toPersistence(host);

      const hosts = manager.getRepository(HostOrmEntity);
      // Cast around TypeORM's `QueryDeepPartialEntity` recursion, which cannot
      // represent the free-form `capabilities` jsonb.
      await hosts.insert(record as Parameters<typeof hosts.insert>[0]);
      const inventory = this.mapper.toRegisterInventory(host);
      if (inventory) {
        await manager.query(
          `INSERT INTO "host_inventory" (
             "hostId", "factsHash", "platform", "osName", "osVersion", "kernelVersion", "arch",
             "hostname", "cpuModel", "cpuCount", "memoryTotalBytes", "diskTotalBytes",
             "virtualization", "cloudProvider", "timezone", "bootedAt", "runnerVersion",
             "serviceManager", "tools", "facts", "changedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                   $18, $19, $20, $21)`,
          [
            host.id,
            inventory.factsHash,
            inventory.platform,
            inventory.osName,
            inventory.osVersion,
            inventory.kernelVersion,
            inventory.arch,
            inventory.hostname,
            inventory.cpuModel,
            inventory.cpuCount,
            inventory.memoryTotalBytes,
            inventory.diskTotalBytes,
            inventory.virtualization,
            inventory.cloudProvider,
            inventory.timezone,
            inventory.bootedAt,
            inventory.runnerVersion,
            inventory.serviceManager,
            JSON.stringify(inventory.tools),
            JSON.stringify(inventory.facts),
            input.now,
          ],
        );
      }
      await this.metadata.insertTimeline(manager, host.id, host.timelineEntries(), input.now);
      await this.outbox.stageEvents(manager, host.domainEvents);
      return host;
    });

    if (!registered) return None;

    registered.clearEvents();
    return Some(registered);
  }

  private async withMetadata(records: HostOrmEntity[]): Promise<HostPresence[]> {
    const metadata = await this.metadata.findForHosts(records.map((record) => record.id));
    return records.map((record) => {
      const found = metadata.get(record.id);
      return {
        host: this.mapper.toDomain(record, found),
        online: found?.online ?? false,
        inventory: found?.inventory ?? null,
        vitals: found?.vitals ?? null,
        network: found?.network ?? null,
      };
    });
  }
}
