import { randomInt } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { createTestDatabase } from '../../__tests__/integration-services';
import { GithubInstallationMapper } from '../database/github-installation.mapper';
import { GithubInstallationOrmEntity } from '../database/github-installation.orm-entity';
import { GithubInstallationRepository } from '../database/github-installation.repository';
import {
  GithubInstallationEntity,
  type RefreshInstallationProps,
} from '../domain/github-installation.entity';

/**
 * Two writers on one installation row, against a real Postgres: a disconnect, a
 * reconnect and GitHub's webhooks, each decided on a copy read before the other
 * wrote. What breaks these: a write of the whole aggregate, which put back the
 * suspension or the `deletedAt` its copy was loaded with.
 */
describe('GitHub installation writers (integration)', () => {
  let dataSource: DataSource;
  let installations: GithubInstallationRepository;
  let scope: AccessScope;

  const ASKED = new Date('2026-12-24T10:00:00Z');
  const LATER = new Date('2026-12-24T10:00:05Z');

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [GithubInstallationOrmEntity, OutboxMessageSchema],
    });
    await dataSource.initialize();
    installations = new GithubInstallationRepository(
      dataSource.getRepository(GithubInstallationOrmEntity),
      new GithubInstallationMapper(),
      new OutboxService(dataSource),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    scope = await workspace();
  });

  async function workspace(): Promise<AccessScope> {
    const [organizationId, userId] = [newId<OrganizationId>(), newId<UserId>()];
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, organizationId],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    return { userId, organizationId, teamIds: [], grants: new Map(), bypass: false };
  }

  async function connected(
    owner = scope,
    githubInstallationId = randomInt(1_000_000, 2_000_000_000),
  ): Promise<GithubInstallationEntity> {
    const installation = GithubInstallationEntity.connect(
      {
        organizationId: owner.organizationId ?? testId(''),
        githubInstallationId,
        accountLogin: 'acme-labs',
        accountType: 'Organization',
        repositorySelection: 'selected',
        installedByUserId: owner.userId,
        suspendedAt: null,
      },
      ASKED,
    );
    await installations.insert(installation);
    return installation;
  }

  const refreshed = (changes: Partial<RefreshInstallationProps> = {}) => ({
    accountLogin: 'acme-renamed',
    accountType: 'Organization' as const,
    repositorySelection: 'all' as const,
    installedByUserId: scope.userId,
    suspendedAt: null,
    ...changes,
  });

  const read = async (id: string) => (await installations.findOneByIdForTokenMint(id)).unwrap();

  const revivals = async (id: string): Promise<number> => {
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "outbox_message"
        WHERE "aggregateId" = $1 AND "eventName" = 'InstallationConnectedDomainEvent'`,
      [id],
    );
    return count;
  };

  it('keeps a suspension GitHub reported while the row was being disconnected', async () => {
    const { id, githubInstallationId } = await connected();
    const copy = await read(id);
    await installations.applyStatusChange(
      {
        githubInstallationId,
        occurredAt: LATER,
        suspendedAt: LATER,
      },
      LATER,
    );

    copy.disconnect(ASKED);
    await installations.saveDisconnect(copy);

    const row = await read(id);
    expect(row.deletedAt).toEqual(copy.deletedAt);
    expect(row.suspendedAt).toEqual(LATER);
  });

  // What breaks this: a row stamped by the database's clock instead of the instant of the change.
  it('dates the row by the instant of each change', async () => {
    const { id, githubInstallationId } = await connected();
    expect(await read(id)).toMatchObject({ createdAt: ASKED, updatedAt: ASKED });
    await installations.applyStatusChange(
      { githubInstallationId, occurredAt: ASKED, suspendedAt: ASKED },
      LATER,
    );
    const installation = await read(id);
    expect(installation.updatedAt).toEqual(LATER);

    installation.reconnect(refreshed(), ASKED);
    await installations.saveReconnect(installation, { from: 'live', askedAt: ASKED });
    expect((await read(id)).updatedAt).toEqual(ASKED);

    installation.disconnect(LATER);
    await installations.saveDisconnect(installation);
    expect((await read(id)).updatedAt).toEqual(LATER);
  });

  it('keeps the first of two disconnects', async () => {
    const { id } = await connected();
    const [first, second] = [await read(id), await read(id)];
    first.disconnect(ASKED);
    second.disconnect(LATER);

    await installations.saveDisconnect(first);
    await installations.saveDisconnect(second);

    expect((await read(id)).deletedAt).toEqual(ASKED);
  });

  it('does not bring back a row disconnected while a refresh of it was proven', async () => {
    const { id } = await connected();
    const [refresh, disconnect] = [await read(id), await read(id)];
    disconnect.disconnect(ASKED);
    await installations.saveDisconnect(disconnect);

    refresh.reconnect(refreshed(), LATER);
    await expect(
      installations.saveReconnect(refresh, { from: 'live', askedAt: ASKED }),
    ).resolves.toBe(false);

    const row = await read(id);
    expect(row.deletedAt).toEqual(disconnect.deletedAt);
    expect(row.accountLogin).toBe('acme-labs');
  });

  it('revives a disconnected row once when two reconnects race, with one Connected event', async () => {
    const { id } = await connected();
    const gone = await read(id);
    gone.disconnect(ASKED);
    await installations.saveDisconnect(gone);
    const before = await revivals(id);
    const copies = [await read(id), await read(id)];
    for (const copy of copies) copy.reconnect(refreshed(), LATER);

    const won = await Promise.all(
      copies.map((copy) =>
        installations.saveReconnect(copy, { from: 'disconnected', askedAt: ASKED }),
      ),
    );

    expect(won.filter(Boolean)).toHaveLength(1);
    expect((await read(id)).deletedAt).toBeNull();
    expect(await revivals(id)).toBe(before + 1);
  });

  it.each([
    ['keeps a suspension GitHub dates after the claim was read', LATER, LATER],
    ['writes the claim’s answer over an older suspension', new Date('2026-12-24T09:00:00Z'), null],
  ])('%s', async (_case, suspendedAt, expected) => {
    const { id, githubInstallationId } = await connected();
    const copy = await read(id);
    await installations.applyStatusChange(
      {
        githubInstallationId,
        occurredAt: suspendedAt,
        suspendedAt,
      },
      LATER,
    );

    copy.reconnect(refreshed(), LATER);
    await installations.saveReconnect(copy, { from: 'live', askedAt: ASKED });

    const row = await read(id);
    expect(row.suspendedAt).toEqual(expected);
    expect(row.accountLogin).toBe('acme-renamed');
  });

  it('refuses a revival with GITHUB_003 when another workspace took the claim', async () => {
    const mine = await connected();
    const gone = await read(mine.id);
    gone.disconnect(ASKED);
    await installations.saveDisconnect(gone);
    await connected(await workspace(), mine.githubInstallationId);

    gone.reconnect(refreshed(), LATER);
    await expect(
      installations.saveReconnect(gone, { from: 'disconnected', askedAt: ASKED }),
    ).rejects.toMatchObject({ code: 'GITHUB_003' });
    expect((await read(mine.id)).deletedAt).not.toBeNull();
  });

  it('answers any other unique violation as itself, never as a taken claim', async () => {
    const mine = await connected();
    const sameId = GithubInstallationEntity.create({
      id: mine.id,
      props: {
        ...refreshed(),
        organizationId: mine.organizationId,
        githubInstallationId: mine.githubInstallationId + 1,
        deletedAt: null,
      },
    });

    await expect(installations.insert(sameId)).rejects.not.toHaveProperty('code', 'GITHUB_003');
  });
});
