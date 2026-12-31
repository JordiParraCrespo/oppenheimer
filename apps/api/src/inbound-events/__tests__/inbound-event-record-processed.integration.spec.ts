import { type DomainEvent, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { DataSource, type EntityManager, type Logger as TypeOrmLogger } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { InboundDeliveryOrmEntity } from '../database/inbound-delivery.orm-entity';
import { InboundEventMapper } from '../database/inbound-event.mapper';
import { InboundEventOrmEntity } from '../database/inbound-event.orm-entity';
import {
  INBOUND_EVENT_INSERT_BATCH,
  InboundEventRepository,
} from '../database/inbound-event.repository';
import type { ExternalEvent, InboundDelivery } from '../domain/external-event.types';

/**
 * `recordProcessed` against a real Postgres, where its inserts are written in
 * bounded multi-row batches: what each workspace stores and the
 * `ExternalEventReceived` notifications it stages are the ones the
 * one-insert-per-event loop produced, in the same order and with each
 * notification naming the row its own business key landed as. Covers rows
 * already stored, the same event twice in one delivery, a batch that fails
 * halfway (nothing of the call survives), and two deliveries of the same
 * events racing. The statement count is the measurement the batching is for.
 */
/** The real outbox, keeping the order `recordProcessed` handed it its notifications. */
class RecordingOutbox extends OutboxService {
  readonly handed: DomainEvent[] = [];

  override async stageEvents(manager: EntityManager, events: readonly DomainEvent[]) {
    await super.stageEvents(manager, events);
    this.handed.push(...events);
  }
}

describe('inbound events recordProcessed (integration)', () => {
  let dataSource: DataSource;
  let outbox: RecordingOutbox;
  let store: InboundEventRepository;
  const statements: string[] = [];

  const ORGS = [
    testId<OrganizationId>('51111111-1111-4111-8111-111111111111'),
    testId<OrganizationId>('52222222-2222-4222-8222-222222222222'),
    testId<OrganizationId>('53333333-3333-4333-8333-333333333333'),
    testId<OrganizationId>('54444444-4444-4444-8444-444444444444'),
    testId<OrganizationId>('55555555-5555-4555-8555-555555555555'),
  ];
  /** A workspace that does not exist: its rows fail the organization foreign key. */
  const MISSING_ORG = testId<OrganizationId>('5fffffff-ffff-4fff-8fff-ffffffffffff');

  const recorder: TypeOrmLogger = {
    logQuery: (query) => {
      statements.push(query);
    },
    logQueryError: () => {},
    logQuerySlow: () => {},
    logSchemaBuild: () => {},
    logMigration: () => {},
    log: () => {},
  };

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [InboundDeliveryOrmEntity, InboundEventOrmEntity, OutboxMessageSchema],
      logging: ['query'],
      logger: recorder,
    });
    await dataSource.initialize();
    outbox = new RecordingOutbox(dataSource);
    store = new InboundEventRepository(
      dataSource,
      dataSource.getRepository(InboundEventOrmEntity),
      outbox,
      new InboundEventMapper(),
    );
    for (const [index, id] of ORGS.entries()) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, $2, $2)`,
        [id, `org-${index}`],
      );
    }
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function newDelivery(deliveryId: string): Promise<InboundDelivery> {
    await store.receive({
      source: 'github',
      deliveryId,
      eventName: 'issues',
      payload: {},
      payloadDigest: deliveryId.padEnd(64, '0'),
      correlationId: `corr-${deliveryId}`,
    });
    const [{ id }]: { id: string }[] = await dataSource.query(
      `SELECT "id" FROM "inbound_delivery" WHERE "deliveryId" = $1`,
      [deliveryId],
    );
    return {
      id,
      source: 'github',
      deliveryId,
      eventName: 'issues',
      payload: {},
      receivedAt: new Date(),
    };
  }

  function event(externalId: string, index: number, type = 'issue_opened'): ExternalEvent {
    return {
      source: 'github',
      type,
      externalId,
      subject: { kind: 'repository', ref: String(index % 7), name: `acme/repo-${index % 7}` },
      actor: {
        login: `someone-${index % 3}`,
        isOwnApp: index % 5 === 0,
        id: index % 2 === 0 ? `${index}` : undefined,
      },
      attributes: { number: index, labels: [`l${index % 4}`] },
      context: { url: `https://example.test/${index}` },
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      schemaVersion: 1,
    };
  }

  function eventsFor(prefix: string, count: number): ExternalEvent[] {
    return Array.from({ length: count }, (_, index) => event(`${prefix}:${index}`, index));
  }

  /**
   * What a call did: the statements it sent, the notifications in the order
   * it handed them over, and how many `outbox_message` rows that left (none,
   * after a rollback).
   */
  async function staging<T>(work: () => Promise<T>) {
    const from = outbox.handed.length;
    const before = await countNotificationRows();
    statements.length = 0;
    const settled: { value?: T; error?: unknown } = await work().then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    const sent = [...statements];
    const notifications = outbox.handed.slice(from).map((each) => ({
      aggregateId: each.aggregateId,
      payload: JSON.parse(JSON.stringify(each)) as Record<string, unknown>,
    }));
    return {
      ...settled,
      statements: sent,
      inserts: sent.filter((sql) => sql.includes('INSERT INTO "inbound_event"')).length,
      notifications,
      rows: (await countNotificationRows()) - before,
    };
  }

  async function countNotificationRows(): Promise<number> {
    const [{ count }]: { count: number }[] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "outbox_message"
        WHERE "eventName" = 'ExternalEventReceivedDomainEvent'`,
    );
    return count;
  }

  it('stores 3 workspaces × 200 events in bounded batches and notifies each new row once, in order', async () => {
    const delivery = await newDelivery('measure-1');
    const orgs = ORGS.slice(0, 3);
    const events = eventsFor('measure', 200);
    // Already stored for the second workspace by an earlier delivery: skipped,
    // and not notified again.
    const earlier = await newDelivery('measure-0');
    await store.recordProcessed(earlier, [testId(orgs[1])], [events[10], events[150]]);
    // The same event twice in one delivery, the second with another type:
    // the first one is what is stored and notified, as the loop did.
    const withRepeat = [...events, event('measure:42', 42, 'issue_closed')];

    const run = await staging(() => store.recordProcessed(delivery, orgs, withRepeat));

    const newlyStored = 3 * 200 - 2;
    expect(run).toMatchObject({ value: newlyStored, rows: newlyStored });
    // Regression: one INSERT per workspace and event (603 here, 607 statements
    // in all) is what this replaced; the rest is the transaction, the
    // delivery's update and the outbox's one insert. The repeat is not sent.
    expect(run.inserts).toBe(Math.ceil((3 * events.length) / INBOUND_EVENT_INSERT_BATCH));
    expect(run.statements).toHaveLength(run.inserts + 4);

    const expected: { organizationId: OrganizationId; externalId: string }[] = [];
    for (const organizationId of orgs) {
      for (const [index, each] of events.entries()) {
        if (organizationId === orgs[1] && (index === 10 || index === 150)) continue;
        expected.push({ organizationId, externalId: each.externalId });
      }
    }
    expect(
      run.notifications.map(({ payload }) => ({
        organizationId: payload.organizationId,
        externalId: payload.externalId,
      })),
    ).toEqual(expected);
    const stored: { id: string; organizationId: OrganizationId; externalId: string }[] =
      await dataSource.query(
        `SELECT "id", "organizationId", "externalId" FROM "inbound_event"
          WHERE "inboundDeliveryId" = $1`,
        [delivery.id],
      );
    const idOf = new Map(stored.map((row) => [`${row.organizationId}|${row.externalId}`, row.id]));
    expect(stored).toHaveLength(newlyStored);
    for (const { aggregateId, payload } of run.notifications) {
      expect(aggregateId).toBe(idOf.get(`${payload.organizationId}|${payload.externalId}`));
    }

    const repeat = run.notifications.find(
      ({ payload }) => payload.organizationId === orgs[0] && payload.externalId === 'measure:42',
    );
    expect(repeat?.payload).toMatchObject({
      eventType: 'issue_opened',
      source: 'github',
      subjectKind: 'repository',
      subjectRef: '0',
      actorLogin: 'someone-0',
      actorIsOwnApp: false,
      actorId: '42',
      attributes: { number: 42, labels: ['l2'] },
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 42)).toISOString(),
    });
    const [row] = await dataSource.query(
      `SELECT "eventType", "context", "actorId", "actorIsOwnApp", "occurredAt"
         FROM "inbound_event" WHERE "id" = $1`,
      [repeat?.aggregateId],
    );
    expect(row).toEqual({
      eventType: 'issue_opened',
      context: { url: 'https://example.test/42', subjectName: 'acme/repo-0' },
      actorId: '42',
      actorIsOwnApp: false,
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 42)),
    });
    const [{ eventCount, status }] = await dataSource.query(
      `SELECT "eventCount", "status" FROM "inbound_delivery" WHERE "id" = $1`,
      [delivery.id],
    );
    expect({ eventCount, status }).toEqual({ eventCount: newlyStored, status: 'processed' });

    // The re-run stores nothing, stages nothing and keeps the count.
    const rerun = await staging(() => store.recordProcessed(delivery, orgs, withRepeat));
    expect(rerun).toMatchObject({ value: 0, rows: 0, notifications: [] });
    const [after] = await dataSource.query(
      `SELECT "eventCount" FROM "inbound_delivery" WHERE "id" = $1`,
      [delivery.id],
    );
    expect(after.eventCount).toBe(newlyStored);
  });

  it('rolls back every batch, the delivery and the notifications when a middle batch fails', async () => {
    const delivery = await newDelivery('rollback-1');
    // Rows are laid out workspace by workspace: the first two workspaces fill
    // the first batch, the missing one opens the second, one more the third.
    const perOrg = INBOUND_EVENT_INSERT_BATCH / 2;
    const orgs = [ORGS[0], ORGS[1], MISSING_ORG, ORGS[2], ORGS[3]];
    const events = eventsFor('rollback', perOrg);

    const run = await staging(() => store.recordProcessed(delivery, orgs, events));

    expect(run).toMatchObject({
      error: { constraint: 'FK_inbound_event_organization' },
      rows: 0,
    });
    // The first batch was written before the second failed.
    expect(run.inserts).toBe(2);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "inbound_event" WHERE "externalId" LIKE 'rollback:%'`,
    );
    expect(count).toBe(0);
    const [row] = await dataSource.query(
      `SELECT "eventCount", "status" FROM "inbound_delivery" WHERE "id" = $1`,
      [delivery.id],
    );
    expect(row).toEqual({ eventCount: 0, status: 'received' });
  });

  it('stores and notifies each event once when two deliveries of the same events race', async () => {
    const first = await newDelivery('race-1');
    const second = await newDelivery('race-2');
    const orgs = ORGS.slice(0, 3);
    const events = eventsFor('race', 200);

    const run = await staging(() =>
      Promise.all([
        store.recordProcessed(first, orgs, events),
        store.recordProcessed(second, orgs, events),
      ]),
    );

    expect(run).toMatchObject({ rows: 3 * 200 });
    expect((run.value ?? [0, 0]).reduce((sum, each) => sum + each, 0)).toBe(3 * 200);
    expect(new Set(run.notifications.map(({ aggregateId }) => aggregateId)).size).toBe(3 * 200);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "inbound_event" WHERE "externalId" LIKE 'race:%'`,
    );
    expect(count).toBe(3 * 200);
    const counts: { eventCount: number }[] = await dataSource.query(
      `SELECT "eventCount" FROM "inbound_delivery" WHERE "id" = ANY($1)`,
      [[first.id, second.id]],
    );
    expect(counts.reduce((sum, { eventCount }) => sum + eventCount, 0)).toBe(3 * 200);
  });
});
