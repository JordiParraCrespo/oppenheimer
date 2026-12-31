import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { MailWatchStateMapper } from '../database/mail-watch-state.mapper';
import { MailWatchStateOrmEntity } from '../database/mail-watch-state.orm-entity';
import { MailWatchStateRepository } from '../database/mail-watch-state.repository';
import type { MailWatchState } from '../domain/mail-track.types';

/**
 * A tracked watch's ledger against a real Postgres, through the repository
 * the poll uses: written at the version it was read at, so of two polls that
 * overlap only one moves it; inserted only for a trigger still there; and
 * gone with its trigger. What the poll decides over it is
 * `poll-watched-mail.tracked.spec.ts`.
 */
describe('Mail watch state (integration)', () => {
  let dataSource: DataSource;
  let states: MailWatchStateRepository;
  let organizationId: OrganizationId;
  let triggerId: string;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [MailWatchStateOrmEntity],
    });
    await dataSource.initialize();
    states = new MailWatchStateRepository(
      dataSource.getRepository(MailWatchStateOrmEntity),
      new MailWatchStateMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    const userId = randomUUID();
    const automationId = randomUUID();
    triggerId = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    const botId = randomUUID();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Ava')`,
      [botId, organizationId],
    );
    // The automation names its revision, deferred to the commit, so both go in one transaction.
    const revisionId = randomUUID();
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO automation (id, "organizationId", "ownerUserId", name, "currentRevisionId",
           "runTarget", "botId")
         VALUES ($1, $2, $3, 'Parcels', $4, 'bot', $5)`,
        [automationId, organizationId, userId, revisionId, botId],
      );
      await manager.query(
        `INSERT INTO automation_revision (id, "organizationId", "automationId", number, prompt)
         VALUES ($1, $2, $3, 1, 'Tell me about my parcels')`,
        [revisionId, organizationId, automationId],
      );
    });
    await dataSource.query(
      `INSERT INTO automation_trigger (id, "organizationId", "automationId", "position", source,
         "eventType", config)
       VALUES ($1, $2, $3, 0, 'gmail', 'mail_received', '{}')`,
      [triggerId, organizationId, automationId],
    );
  });

  const state = (overrides: Partial<MailWatchState> = {}): MailWatchState => ({
    triggerId,
    organizationId,
    historyId: '200',
    items: [{ key: 'A1', state: 'shipped', messageId: 'm1', at: new Date('2026-11-20T10:00:00Z') }],
    pending: null,
    version: 0,
    ...overrides,
  });

  it('inserts a first ledger once, and reads it back whole', async () => {
    expect(await states.write(state())).toBe(true);
    expect(await states.write(state({ historyId: '300' }))).toBe(false);

    const [read] = await states.findMany([triggerId]);
    expect(read).toEqual({ ...state(), version: 1 });
  });

  it('keeps the delivery a change owes with it until it is cleared', async () => {
    const pending = { deliveryId: 'conn:track:t:abc', payload: { changeId: 'abc', changes: [] } };
    await states.write(state({ pending }));
    const [owed] = await states.findMany([triggerId]);
    expect(owed.pending).toEqual(pending);

    expect(await states.write({ ...owed, pending: null })).toBe(true);
    const [cleared] = await states.findMany([triggerId]);
    expect(cleared).toMatchObject({ pending: null, version: 2, historyId: '200' });
  });

  it('lets only one of two polls that read the same version move it', async () => {
    await states.write(state());
    const [read] = await states.findMany([triggerId]);

    expect(await states.write({ ...read, historyId: '300' })).toBe(true);
    expect(await states.write({ ...read, historyId: '400' })).toBe(false);
    const [now] = await states.findMany([triggerId]);
    expect(now).toMatchObject({ historyId: '300', version: 2 });
  });

  it("never keeps a ledger under another workspace's trigger", async () => {
    const elsewhere = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Other', $2)`,
      [elsewhere, `other-${elsewhere.slice(0, 8)}`],
    );
    expect(await states.write(state({ organizationId: elsewhere }))).toBe(false);
    expect(await states.findMany([triggerId])).toEqual([]);
    await expect(
      dataSource.query(
        `INSERT INTO "mail_watch_state" ("triggerId", "organizationId") VALUES ($1, $2)`,
        [triggerId, elsewhere],
      ),
    ).rejects.toMatchObject({ constraint: 'FK_mail_watch_state_trigger' });
  });

  it('keeps nothing for a trigger deleted since the poll read it, and goes with its trigger', async () => {
    await states.write(state());
    await dataSource.query(`DELETE FROM automation_trigger WHERE id = $1`, [triggerId]);
    expect(await states.findMany([triggerId])).toEqual([]);

    expect(await states.write(state())).toBe(false);
    expect(await states.findMany([triggerId])).toEqual([]);
  });
});
