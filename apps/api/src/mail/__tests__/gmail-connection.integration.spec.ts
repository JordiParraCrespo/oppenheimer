import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { GmailConnectionMapper } from '../database/gmail-connection.mapper';
import { GmailConnectionOrmEntity } from '../database/gmail-connection.orm-entity';
import { GmailConnectionRepository } from '../database/gmail-connection.repository';
import { GmailWatchCheckOrmEntity } from '../database/gmail-watch-check.orm-entity';

/**
 * The poll's history marks against a real Postgres, through the repository
 * the poll uses: the marks of the accounts the poll did not read are dropped,
 * so an account watched again after a pause, a deleted routine or a revoked
 * grant starts from now; and a poll that read with a mark since dropped
 * moves nothing. And the account's health (`gmail_watch_check`): one row per
 * account however often it is read, an older answer never overwriting a newer
 * one, read back with the caller's accounts. The poll's decisions over a
 * double are `poll-watched-mail.command-handler.spec.ts`.
 */
describe('Gmail connection history marks (integration)', () => {
  let dataSource: DataSource;
  let connections: GmailConnectionRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [GmailConnectionOrmEntity, GmailWatchCheckOrmEntity, OutboxMessageSchema],
    });
    await dataSource.initialize();
    connections = new GmailConnectionRepository(
      dataSource.getRepository(GmailConnectionOrmEntity),
      new GmailConnectionMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    userId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  async function insertConnection(historyId: string | null): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "gmail_connection"
         ("id", "organizationId", "userId", "googleSubject", "accountEmail", "label",
          "refreshTokenSealed", "historyId")
       VALUES ($1, $2, $3, $4, 'ana@gmail.test', 'Personal', '\\x00', $5)`,
      [id, organizationId, userId, `sub-${id}`, historyId],
    );
    return id;
  }

  async function markOf(id: string): Promise<string | null> {
    const [row]: { historyId: string | null }[] = await dataSource.query(
      `SELECT "historyId" FROM "gmail_connection" WHERE "id" = $1`,
      [id],
    );
    return row.historyId;
  }

  it('drops the mark of every account the poll did not read, and keeps the rest', async () => {
    const read = await insertConnection('100');
    const unwatched = await insertConnection('200');
    const fresh = await insertConnection(null);

    const dropped = await connections.forgetHistoryExcept([read]);

    expect(dropped).toBeGreaterThanOrEqual(1);
    expect(await markOf(read)).toBe('100');
    expect(await markOf(unwatched)).toBeNull();
    expect(await markOf(fresh)).toBeNull();
  });

  it('drops every mark when the poll read nothing', async () => {
    const id = await insertConnection('300');

    await connections.forgetHistoryExcept([]);

    expect(await markOf(id)).toBeNull();
  });

  // What breaks this: a poll that read with the old mark putting it back
  // after the mark was dropped, so the gap's mail would wake routines later.
  it('moves no mark that was dropped since the poll read it', async () => {
    const id = await insertConnection('400');
    const [loaded] = await connections.findManyForSystem([id]);

    await connections.forgetHistoryExcept([]);

    await expect(connections.markHistory(loaded, '500')).resolves.toBe(false);
    expect(await markOf(id)).toBeNull();
  });

  describe('a grant Google dropped', () => {
    const scope = (): AccessScope => ({
      userId,
      organizationId,
      teamIds: [],
      grants: new Map(),
      bypass: false,
    });
    const load = async (id: string) => (await connections.findOwnById(scope(), id)).unwrap();
    async function announced(id: string): Promise<number> {
      const [{ count }]: { count: string }[] = await dataSource.query(
        `SELECT count(*) FROM "outbox_message"
          WHERE "aggregateId" = $1 AND "eventName" = 'GmailConnectionChangedDomainEvent'`,
        [id],
      );
      return Number(count);
    }

    // What breaks this: two calls that fail together each writing the loss,
    // so the Inbox sees two and a mark on the first no longer holds.
    it('is written and announced once, however many calls fail on it', async () => {
      const id = await insertConnection(null);
      const [first, second] = [await load(id), await load(id)];
      first.revoke(new Date());
      await connections.markRevoked(first);
      const lostAt = (await load(id)).disconnectedAt;
      expect(lostAt).toBeInstanceOf(Date);

      second.revoke(new Date());
      await connections.markRevoked(second);

      expect(await load(id)).toMatchObject({ status: 'revoked', disconnectedAt: lostAt });
      expect(await announced(id)).toBe(1);
    });

    // What breaks this: a call still running on the old grant when the person
    // reconnects, reporting the account they just fixed as lost.
    it('never undoes a reconnect made while the failing call ran', async () => {
      const id = await insertConnection(null);
      const stale = await load(id);
      const fresh = await load(id);
      fresh.revoke(new Date());
      await connections.markRevoked(fresh);
      fresh.reconnect(
        {
          googleSubject: fresh.googleSubject,
          accountEmail: fresh.accountEmail,
          refreshTokenSealed: Buffer.from('new grant'),
          scopes: [],
        },
        new Date(),
      );
      await connections.saveGrant(fresh);

      stale.revoke(new Date());
      await connections.markRevoked(stale);

      expect(await load(id)).toMatchObject({ status: 'active', disconnectedAt: null });
      expect(await announced(id)).toBe(2);
    });
  });

  describe('watch health', () => {
    const scope = (): AccessScope => ({
      userId,
      organizationId,
      teamIds: [],
      grants: new Map(),
      bypass: false,
    });
    const T1 = new Date('2026-11-29T10:00:00Z');
    const T2 = new Date('2026-11-29T10:01:00Z');

    it('keeps one row per account, and reads it back with the account', async () => {
      const id = await insertConnection('100');
      await connections.recordWatchRead(id, T1, false);
      await connections.recordWatchRead(id, T2, true);

      const [{ count }]: { count: string }[] = await dataSource.query(
        `SELECT count(*) FROM "gmail_watch_check" WHERE "connectionId" = $1`,
        [id],
      );
      expect(Number(count)).toBe(1);
      const [own] = await connections.findAllOwn(scope());
      expect(own.watchCheck).toEqual({
        checkedAt: T2,
        failedAt: null,
        failure: null,
        historyResetAt: T2,
      });
      expect(own.watchStateAt(T2)).toBe('history_reset');
    });

    it('never moves a check, a reset or a failure back to an older answer', async () => {
      const id = await insertConnection('100');
      await connections.recordWatchRead(id, T2, true);
      await connections.recordWatchRead(id, T1, true);
      await connections.recordWatchFailure(id, T2, 'rate_limited');
      await connections.recordWatchFailure(id, T1, 'unavailable');

      const own = (await connections.findOwnById(scope(), id)).unwrap();
      expect(own.watchCheck).toMatchObject({
        checkedAt: T2,
        failedAt: T2,
        failure: 'rate_limited',
      });
    });

    it('says an account failing after its last good read is failing', async () => {
      const id = await insertConnection('100');
      await connections.recordWatchRead(id, T1, false);
      await connections.recordWatchFailure(id, T2, 'unavailable');

      const own = (await connections.findOwnById(scope(), id)).unwrap();
      expect(own.watchStateAt(T2)).toBe('failing');
    });

    it('writes nothing for an account deleted before its read was recorded', async () => {
      const gone = randomUUID();
      await connections.recordWatchRead(gone, T1, false);
      await connections.recordWatchFailure(gone, T1, 'unavailable');

      const rows: unknown[] = await dataSource.query(
        `SELECT 1 FROM "gmail_watch_check" WHERE "connectionId" = $1`,
        [gone],
      );
      expect(rows).toHaveLength(0);
    });
  });
});
