import { randomBytes } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { type HostId, PAGINATION, type UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { HostMapper } from '../database/host.mapper';
import { HostOrmEntity } from '../database/host.orm-entity';
import { HostRepository } from '../database/host.repository';
import { HostEventOrmEntity } from '../database/host-event.orm-entity';
import { HostInventoryOrmEntity } from '../database/host-inventory.orm-entity';
import { HostMetadataRepository } from '../database/host-metadata.repository';
import { HostNetworkOrmEntity } from '../database/host-network.orm-entity';
import { HostPairingTokenMapper } from '../database/host-pairing-token.mapper';
import { HostPairingTokenOrmEntity } from '../database/host-pairing-token.orm-entity';
import { HostPairingTokenRepository } from '../database/host-pairing-token.repository';
import { HostPresenceOrmEntity } from '../database/host-presence.orm-entity';

/**
 * What `GET /v1/hosts` and `GET /v1/hosts/pairing` read today, pinned before
 * they are paged, so the change that pages them shows what it changed. Both
 * are growable lists with no cut: every row the caller owns or was granted,
 * newest `createdAt` first, past any page the API serves. A host is never
 * deleted on unpair, so `include=unpaired` only grows; the pairing cap
 * counts unspent tokens, so the spent, revoked and expired ones pile up
 * behind it. Neither order has a tie-breaker: rows minted in one instant all
 * come back, in an order nothing promises, which a keyset page has to fix
 * with `id` first. Who may see a host over HTTP is
 * `hosts.integration.spec.ts`, "scoping".
 */
describe('host lists contract (integration)', () => {
  let dataSource: DataSource;
  let hosts: HostRepository;
  let tokens: HostPairingTokenRepository;
  let ownerId: UserId;

  const scopeOf = (userId: UserId, grantedHostIds: readonly HostId[] = []): AccessScope => ({
    userId,
    organizationId: null,
    teamIds: [],
    grants: new Map(grantedHostIds.length ? [['Host', new Set(grantedHostIds)]] : []),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        HostOrmEntity,
        HostEventOrmEntity,
        HostInventoryOrmEntity,
        HostNetworkOrmEntity,
        HostPairingTokenOrmEntity,
        HostPresenceOrmEntity,
        OutboxMessageSchema,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    const outbox = new OutboxService(dataSource);
    const mapper = new HostMapper();
    hosts = new HostRepository(
      dataSource.getRepository(HostOrmEntity),
      mapper,
      outbox,
      new HostMetadataRepository(dataSource, outbox),
    );
    tokens = new HostPairingTokenRepository(
      dataSource.getRepository(HostPairingTokenOrmEntity),
      new HostPairingTokenMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertUser(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  beforeEach(async () => {
    ownerId = await insertUser();
  });

  /** `count` hosts of `owner`, written straight to the table so `createdAt` is the test's. */
  async function insertHosts(
    owner: string,
    count: number,
    { createdAt, unpaired = false }: { createdAt?: string; unpaired?: boolean } = {},
  ): Promise<string[]> {
    const rows: { id: string }[] = await dataSource.query(
      `INSERT INTO host ("ownerUserId", name, "publicKey", "publicKeyFingerprint", "unpairedAt", "createdAt")
       SELECT $1, 'host-' || g, 'key', md5(random()::text) || md5(random()::text),
              CASE WHEN $2 THEN now() END,
              COALESCE($3::timestamptz, now() - make_interval(secs => g))
         FROM generate_series(1, $4) g
       RETURNING id`,
      [owner, unpaired, createdAt ?? null, count],
    );
    return rows.map((row) => row.id);
  }

  async function insertPairingToken(
    state: 'unspent' | 'revoked' | 'expired',
    createdAt: string,
  ): Promise<string> {
    const [row]: { id: string }[] = await dataSource.query(
      `INSERT INTO host_pairing_token
         ("ownerUserId", "intendedName", prefix, "tokenHash", "expiresAt", "revokedAt", "createdAt")
       VALUES ($1, 'laptop', 'opp_pair', $2, $3, $4, $5)
       RETURNING id`,
      [
        ownerId,
        randomBytes(32).toString('hex'),
        state === 'expired' ? '2020-01-01T00:00:00Z' : '2999-01-01T00:00:00Z',
        state === 'revoked' ? createdAt : null,
        createdAt,
      ],
    );
    return row.id;
  }

  describe('GET /v1/hosts', () => {
    it('lists every paired host, newest first, past the largest page the API serves', async () => {
      const paired = await insertHosts(ownerId, PAGINATION.MAX_LIMIT + 1);
      await insertHosts(ownerId, 2, { unpaired: true });

      const listed = await hosts.findAllWithPresence(scopeOf(ownerId));

      expect(listed.map((row) => row.host.id)).toEqual(paired);
    });

    it('adds every unpaired host on include=unpaired, since unpairing keeps the row', async () => {
      const paired = await insertHosts(ownerId, 3);
      const unpaired = await insertHosts(ownerId, 4, { unpaired: true });

      const listed = await hosts.findAllWithPresence(scopeOf(ownerId), { includeUnpaired: true });

      expect(listed.map((row) => row.host.id).sort()).toEqual([...paired, ...unpaired].sort());
    });

    it('lists the caller’s own hosts and the ones granted by id, and nobody else’s', async () => {
      const own = await insertHosts(ownerId, 2);
      const colleague = await insertUser();
      const [granted, notGranted] = await insertHosts(colleague, 2);

      const listed = await hosts.findAllWithPresence(scopeOf(ownerId, [testId(granted)]));

      const ids = listed.map((row) => row.host.id);
      expect(ids.sort()).toEqual([...own, granted].sort());
      expect(ids).not.toContain(notGranted);
    });

    it('returns every host of a tie on createdAt, with no tie-breaker to order them by', async () => {
      const tied = await insertHosts(ownerId, 5, { createdAt: '2026-01-01T00:00:00Z' });
      const [newer] = await insertHosts(ownerId, 1, { createdAt: '2026-02-01T00:00:00Z' });

      const listed = await hosts.findAllWithPresence(scopeOf(ownerId));

      const ids = listed.map((row) => row.host.id);
      expect(ids[0]).toBe(newer);
      expect(ids.slice(1).sort()).toEqual([...tied].sort());
    });
  });

  describe('GET /v1/hosts/pairing', () => {
    it('lists every token the caller minted in any state, past the unspent cap and never purged', async () => {
      const unspent = await insertPairingToken('unspent', '2026-03-01T00:00:00Z');
      const history: string[] = [];
      for (let day = 1; day <= 28; day += 1) {
        const createdAt = `2026-02-${String(day).padStart(2, '0')}T00:00:00Z`;
        history.push(await insertPairingToken(day % 2 ? 'revoked' : 'expired', createdAt));
      }
      const colleague = await insertUser();
      await dataSource.query(
        `INSERT INTO host_pairing_token
           ("ownerUserId", "intendedName", prefix, "tokenHash", "expiresAt")
         VALUES ($1, 'theirs', 'opp_pair', $2, '2999-01-01T00:00:00Z')`,
        [colleague, randomBytes(32).toString('hex')],
      );

      const listed = await tokens.findAll(scopeOf(ownerId));

      expect(listed.map((token) => token.id)).toEqual([unspent, ...history.reverse()]);
    });
  });
});
