import { Injectable } from '@nestjs/common';
import { type DomainEvent, OutboxService } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager } from 'typeorm';
import { inventoryChanges } from '../domain/inventory/host-inventory.policy';
import type {
  HostInventory,
  HostNetwork,
  HostTimelineEntry,
  StoredHostInventory,
  TimelineCursor,
} from '../domain/inventory/host-metadata.types';
import { HOST_ONLINE_WINDOW_SECONDS } from './host.repository.port';
import type { HostEventOrmEntity } from './host-event.orm-entity';
import type { HostInventoryOrmEntity } from './host-inventory.orm-entity';
import { HostMetadataMapper } from './host-metadata.mapper';
import type {
  HostMetadata,
  HostMetadataRepositoryPort,
  NetworkObservation,
  RecordedNetwork,
  TimelinePage,
  VitalsReport,
} from './host-metadata.repository.port';
import type { HostNetworkOrmEntity } from './host-network.orm-entity';
import type { HostPresenceOrmEntity } from './host-presence.orm-entity';

type PresenceRow = HostPresenceOrmEntity & { online: boolean };

/**
 * The four side tables, in SQL written out: every statement here is one of
 * their access patterns, and a conditional upsert or a keyset page reads better as the statement it
 * is than as a builder.
 */
@Injectable()
export class HostMetadataRepository implements HostMetadataRepositoryPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
  ) {}

  async findForHosts(hostIds: readonly HostId[]): Promise<Map<string, HostMetadata>> {
    const found = new Map<string, HostMetadata>();
    if (hostIds.length === 0) return found;
    const ids = [...hostIds];
    const [inventories, presences] = await Promise.all([
      this.dataSource.query(`SELECT * FROM "host_inventory" WHERE "hostId" = ANY($1)`, [
        ids,
      ]) as Promise<HostInventoryOrmEntity[]>,
      this.dataSource.query(
        `SELECT *, "lastSeenAt" > now() - ($2 * interval '1 second') AS "online"
           FROM "host_presence" WHERE "hostId" = ANY($1)`,
        [ids, HOST_ONLINE_WINDOW_SECONDS],
      ) as Promise<PresenceRow[]>,
    ]);
    const networkIds = presences.flatMap((row) =>
      row.currentNetworkId ? [row.currentNetworkId] : [],
    );
    const networks: HostNetworkOrmEntity[] = networkIds.length
      ? await this.dataSource.query(`SELECT * FROM "host_network" WHERE "id" = ANY($1)`, [
          networkIds,
        ])
      : [];
    const networkById = new Map(
      networks.map((row) => [row.id, HostMetadataMapper.networkToDomain(row)]),
    );
    const inventoryByHost = new Map(
      inventories.map((row) => [row.hostId, HostMetadataMapper.inventoryToDomain(row)]),
    );
    const presenceByHost = new Map(presences.map((row) => [row.hostId, row]));
    for (const hostId of ids) {
      const presence = presenceByHost.get(hostId);
      found.set(hostId, {
        inventory: inventoryByHost.get(hostId) ?? null,
        vitals: presence ? HostMetadataMapper.vitalsToDomain(presence) : null,
        network: presence?.currentNetworkId
          ? (networkById.get(presence.currentNetworkId) ?? null)
          : null,
        online: presence?.online === true,
      });
    }
    return found;
  }

  /**
   * One row, nothing it writes indexed, so a HOT update. Keeping what is on
   * file means a hello that carries no load does not blank the last heartbeat's.
   *
   * The pairing check rides the insert: the row to write is selected from
   * `host` by primary key with `"unpairedAt" IS NULL`, so an unpaired or
   * unknown host yields no row to insert, nothing is written, and `RETURNING`
   * comes back empty.
   */
  async recordVitalsIfPaired(hostId: HostId, report: VitalsReport, at: Date): Promise<boolean> {
    // A new link: the last heartbeat of the one before is about to be written over,
    // and it is how long the host was on the network that link came from.
    if (report.connectedAt) await dateCurrentNetwork(this.dataSource, hostId);
    const written: unknown[] = await this.dataSource.query(
      `INSERT INTO "host_presence" AS p
         ("hostId", "lastSeenAt", "connectedAt", "roundTripMillis", "loadAverage",
          "memoryAvailableBytes", "diskFreeBytes", "updatedAt")
       SELECT h."id", $2, $3, $4, $5, $6, $7, $2
         FROM "host" h WHERE h."id" = $1 AND h."unpairedAt" IS NULL
       ON CONFLICT ("hostId") DO UPDATE SET
         "lastSeenAt" = EXCLUDED."lastSeenAt",
         "connectedAt" = COALESCE(EXCLUDED."connectedAt", p."connectedAt"),
         "roundTripMillis" = COALESCE(EXCLUDED."roundTripMillis", p."roundTripMillis"),
         "loadAverage" = COALESCE(EXCLUDED."loadAverage", p."loadAverage"),
         "memoryAvailableBytes" = COALESCE(EXCLUDED."memoryAvailableBytes", p."memoryAvailableBytes"),
         "diskFreeBytes" = COALESCE(EXCLUDED."diskFreeBytes", p."diskFreeBytes"),
         "updatedAt" = EXCLUDED."updatedAt"
       RETURNING 1`,
      [
        hostId,
        at,
        report.connectedAt ?? null,
        report.roundTripMillis ?? null,
        report.loadAverage ?? null,
        report.memoryAvailableBytes ?? null,
        report.diskFreeBytes ?? null,
      ],
    );
    return written.length > 0;
  }

  /**
   * The common path is one primary-key read that finds the same hash and
   * writes nothing. Only a real change takes the row lock, re-reads under it
   * (a concurrent hello and heartbeat must not both append the same diff),
   * writes the row and appends what changed.
   */
  async recordInventory(
    hostId: HostId,
    inventory: HostInventory,
    at: Date,
  ): Promise<HostTimelineEntry[]> {
    const [current] = (await this.dataSource.query(
      `SELECT "factsHash", "channel" FROM "host_inventory" WHERE "hostId" = $1`,
      [hostId],
    )) as Pick<HostInventoryOrmEntity, 'factsHash' | 'channel'>[];
    if (current && unchanged(current, inventory)) return [];

    return this.dataSource.transaction(async (manager) => {
      const [locked] = (await manager.query(
        `SELECT * FROM "host_inventory" WHERE "hostId" = $1 FOR UPDATE`,
        [hostId],
      )) as HostInventoryOrmEntity[];
      if (locked && unchanged(locked, inventory)) return [];
      const before: StoredHostInventory | null = locked
        ? HostMetadataMapper.inventoryToDomain(locked)
        : null;
      const after: HostInventory = {
        ...inventory,
        channel: inventory.channel ?? before?.channel ?? null,
      };
      await manager.query(
        `INSERT INTO "host_inventory" (
           "hostId", "factsHash", "platform", "osName", "osVersion", "kernelVersion", "arch",
           "hostname", "cpuModel", "cpuCount", "memoryTotalBytes", "diskTotalBytes",
           "virtualization", "cloudProvider", "timezone", "bootedAt", "runnerVersion",
           "channel", "serviceManager", "tools", "facts", "changedAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                 $18, $19, $20, $21, $22, $22)
         ON CONFLICT ("hostId") DO UPDATE SET
           "factsHash" = EXCLUDED."factsHash", "platform" = EXCLUDED."platform",
           "osName" = EXCLUDED."osName", "osVersion" = EXCLUDED."osVersion",
           "kernelVersion" = EXCLUDED."kernelVersion", "arch" = EXCLUDED."arch",
           "hostname" = EXCLUDED."hostname", "cpuModel" = EXCLUDED."cpuModel",
           "cpuCount" = EXCLUDED."cpuCount", "memoryTotalBytes" = EXCLUDED."memoryTotalBytes",
           "diskTotalBytes" = EXCLUDED."diskTotalBytes",
           "virtualization" = EXCLUDED."virtualization",
           "cloudProvider" = EXCLUDED."cloudProvider", "timezone" = EXCLUDED."timezone",
           "bootedAt" = EXCLUDED."bootedAt", "runnerVersion" = EXCLUDED."runnerVersion",
           "channel" = EXCLUDED."channel", "serviceManager" = EXCLUDED."serviceManager",
           "tools" = EXCLUDED."tools", "facts" = EXCLUDED."facts",
           "changedAt" = EXCLUDED."changedAt", "updatedAt" = EXCLUDED."updatedAt"`,
        [
          hostId,
          after.factsHash,
          after.platform,
          after.osName,
          after.osVersion,
          after.kernelVersion,
          after.arch,
          after.hostname,
          after.cpuModel,
          after.cpuCount,
          after.memoryTotalBytes,
          after.diskTotalBytes,
          after.virtualization,
          after.cloudProvider,
          after.timezone,
          after.bootedAt,
          after.runnerVersion,
          after.channel,
          after.serviceManager,
          JSON.stringify(after.tools),
          JSON.stringify(after.facts),
          at,
        ],
      );
      const entries = inventoryChanges(before, after);
      await this.insertTimeline(manager, hostId, entries, at);
      return entries;
    });
  }

  /**
   * Under the presence row's lock, so two links racing on a reconnect agree
   * on what "before" was, and an unpair that cleared the network meanwhile is seen.
   */
  async recordNetwork(
    hostId: HostId,
    observation: NetworkObservation,
    at: Date,
    eventsFor?: (movedFrom: HostNetwork, network: HostNetwork) => DomainEvent[],
  ): Promise<Option<RecordedNetwork>> {
    return this.outbox.transaction(async (manager) => {
      const [presence] = (await manager.query(
        `SELECT "currentNetworkId" FROM "host_presence" WHERE "hostId" = $1 FOR UPDATE`,
        [hostId],
      )) as Pick<HostPresenceOrmEntity, 'currentNetworkId'>[];
      // allow(unscoped-read): the host's own link reports, known by its host id alone.
      const paired: unknown[] = await manager.query(
        `SELECT 1 FROM "host" WHERE "id" = $1 AND "unpairedAt" IS NULL`,
        [hostId],
      );
      if (paired.length === 0) return None;
      const [row] = (await manager.query(
        `INSERT INTO "host_network" AS n
           ("hostId", "ip", "countryCode", "region", "city", "asn", "asnOrg",
            "firstSeenAt", "lastSeenAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $8)
         ON CONFLICT ("hostId", "ip") DO UPDATE SET
           "lastSeenAt" = EXCLUDED."lastSeenAt",
           "countryCode" = COALESCE(EXCLUDED."countryCode", n."countryCode"),
           "region" = COALESCE(EXCLUDED."region", n."region"),
           "city" = COALESCE(EXCLUDED."city", n."city"),
           "asn" = COALESCE(EXCLUDED."asn", n."asn"),
           "asnOrg" = COALESCE(EXCLUDED."asnOrg", n."asnOrg"),
           "updatedAt" = EXCLUDED."updatedAt"
         RETURNING *`,
        [
          hostId,
          observation.ip,
          observation.countryCode,
          observation.region,
          observation.city,
          observation.asn,
          observation.asnOrg,
          at,
        ],
      )) as HostNetworkOrmEntity[];
      const network = HostMetadataMapper.networkToDomain(row);

      const previousId = presence?.currentNetworkId ?? null;
      let movedFrom: HostNetwork | null = null;
      if (previousId && previousId !== network.id) {
        const [previous] = (await manager.query(`SELECT * FROM "host_network" WHERE "id" = $1`, [
          previousId,
        ])) as HostNetworkOrmEntity[];
        movedFrom = previous ? HostMetadataMapper.networkToDomain(previous) : null;
      }
      if (previousId !== network.id) {
        await manager.query(
          `UPDATE "host_presence" SET "currentNetworkId" = $2 WHERE "hostId" = $1`,
          [hostId, network.id],
        );
      }
      if (movedFrom) {
        await this.insertTimeline(
          manager,
          hostId,
          [
            {
              kind: 'network_changed',
              payload: { from: networkSummary(movedFrom), to: networkSummary(network) },
            },
          ],
          at,
        );
        await this.outbox.stageEvents(manager, eventsFor?.(movedFrom, network) ?? []);
      }
      return Some({ network, movedFrom });
    });
  }

  /** One row over the page, to know there is more. */
  async findTimeline(
    hostId: HostId,
    before: TimelineCursor | null,
    limit: number,
  ): Promise<TimelinePage> {
    const rows = (await this.dataSource.query(
      before
        ? `SELECT * FROM "host_event" WHERE "hostId" = $1 AND ("occurredAt", "id") < ($3, $4)
             ORDER BY "occurredAt" DESC, "id" DESC LIMIT $2`
        : `SELECT * FROM "host_event" WHERE "hostId" = $1
             ORDER BY "occurredAt" DESC, "id" DESC LIMIT $2`,
      before ? [hostId, limit + 1, before.occurredAt, before.id] : [hostId, limit + 1],
    )) as HostEventOrmEntity[];
    const page = rows.slice(0, limit).map((row) => HostMetadataMapper.timelineToDomain(row));
    const last = page[page.length - 1];
    return {
      entries: page,
      next: rows.length > limit && last ? { occurredAt: last.occurredAt, id: last.id } : null,
    };
  }

  /**
   * A batch through the index, never a host's current network: a host silent past the
   * cutoff keeps the one it was last on, which its page shows, though the address
   * leaves its timeline (`clearTimelineAddressesUnseenSince`).
   */
  async deleteNetworksUnseenSince(cutoff: Date, batch: number): Promise<number> {
    const [, count] = (await this.dataSource.query(
      `DELETE FROM "host_network" WHERE ctid = ANY (ARRAY(
         SELECT n.ctid FROM "host_network" n
          WHERE n."lastSeenAt" < $1
            AND NOT EXISTS (SELECT 1 FROM "host_presence" p WHERE p."currentNetworkId" = n."id")
          LIMIT $2))`,
      [cutoff, batch],
    )) as [unknown, number];
    return count;
  }

  /**
   * A move holds two addresses, `from` and `to`, and each goes by its own last use,
   * never by when the entry was written: an address left long before the move is
   * expired on the day of it. So this reads the whole table, which grows with
   * changes and not with heartbeats. The entry and what else it says stay.
   */
  async clearTimelineAddressesUnseenSince(cutoff: Date, batch: number): Promise<number> {
    const [, count] = (await this.dataSource.query(
      `UPDATE "host_event" e SET "payload" = e."payload"
          #- CASE WHEN ${addressUnseenSql('from')} THEN '{from,ip}'::text[] ELSE '{}'::text[] END
          #- CASE WHEN ${addressUnseenSql('to')} THEN '{to,ip}'::text[] ELSE '{}'::text[] END
        WHERE e.ctid = ANY (ARRAY(
         SELECT e.ctid FROM "host_event" e
          WHERE e."kind" = 'network_changed'
            AND (${addressUnseenSql('from')} OR ${addressUnseenSql('to')})
          LIMIT $2))`,
      [cutoff, batch],
    )) as [unknown, number];
    return count;
  }

  /** A batch through the BRIN. */
  async deleteTimelineBefore(cutoff: Date, batch: number): Promise<number> {
    const [, count] = (await this.dataSource.query(
      `DELETE FROM "host_event" WHERE ctid = ANY (ARRAY(
         SELECT ctid FROM "host_event" WHERE "occurredAt" < $1 LIMIT $2))`,
      [cutoff, batch],
    )) as [unknown, number];
    return count;
  }

  /**
   * Append timeline entries on the caller's transaction — the host's own save
   * or registration, or an inventory or network write — so a change and its
   * entry commit together.
   */
  async insertTimeline(
    manager: EntityManager,
    hostId: HostId,
    entries: readonly HostTimelineEntry[],
    at: Date,
  ): Promise<void> {
    if (entries.length === 0) return;
    // In the order given: the ids break the tie between entries of one instant.
    await manager.query(
      `INSERT INTO "host_event" ("hostId", "kind", "payload", "occurredAt")
       SELECT $1, entry."kind", entry."payload"::jsonb, $4
         FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS entry("kind", "payload", "position")
        ORDER BY entry."position"`,
      [
        hostId,
        entries.map((entry) => entry.kind),
        entries.map((entry) => JSON.stringify(entry.payload)),
        at,
      ],
    );
  }

  async clearCurrentNetwork(manager: EntityManager, hostId: HostId): Promise<void> {
    // The presence row first, as `recordNetwork` locks it, so one waits for the other and they never deadlock.
    await manager.query(`SELECT 1 FROM "host_presence" WHERE "hostId" = $1 FOR UPDATE`, [hostId]);
    await dateCurrentNetwork(manager, hostId);
    await manager.query(
      `UPDATE "host_presence" SET "currentNetworkId" = NULL WHERE "hostId" = $1 AND "currentNetworkId" IS NOT NULL`,
      [hostId],
    );
  }
}

/**
 * Dates a host's current network by its last heartbeat. The row is written when a
 * link opens and never while it is up, so this runs before the network stops being
 * the current one, or its host's heartbeats start to say another.
 */
async function dateCurrentNetwork(
  database: Pick<EntityManager, 'query'>,
  hostId: HostId,
): Promise<void> {
  await database.query(
    `UPDATE "host_network" n SET "lastSeenAt" = p."lastSeenAt", "updatedAt" = p."lastSeenAt"
       FROM "host_presence" p
      WHERE p."hostId" = $1 AND n."id" = p."currentNetworkId" AND n."lastSeenAt" < p."lastSeenAt"`,
    [hostId],
  );
}

function unchanged(
  row: Pick<HostInventoryOrmEntity, 'factsHash' | 'channel'>,
  inventory: HostInventory,
): boolean {
  return (
    row.factsHash === inventory.factsHash &&
    (inventory.channel === null || inventory.channel === row.channel)
  );
}

/**
 * Whether one address of a `network_changed` entry (`e`) was last used before `$1`:
 * no row of its host says otherwise, or none is left. `host_network` is dated when
 * a link opens and when it is left, so the network a host is on now goes by its
 * heartbeats too.
 */
function addressUnseenSql(side: 'from' | 'to'): string {
  const address = `e."payload" #>> '{${side},ip}'`;
  return `(${address} IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM "host_network" n
       LEFT JOIN "host_presence" p ON p."hostId" = n."hostId" AND p."currentNetworkId" = n."id"
      WHERE n."hostId" = e."hostId" AND host(n."ip") = ${address}
        AND GREATEST(n."lastSeenAt", p."lastSeenAt") >= $1))`;
}

/** What the timeline and the notice say about a network: never its id. */
function networkSummary(network: HostNetwork): Record<string, unknown> {
  return {
    ip: network.ip,
    countryCode: network.countryCode,
    region: network.region,
    city: network.city,
    asn: network.asn,
    asnOrg: network.asnOrg,
  };
}
