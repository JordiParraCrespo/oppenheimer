import { Duration, systemClock } from '@oppenheimer/backend-core';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { sentStatements } from '../../__tests__/sent-statements.spec-support';
import { InboundDeliveryOrmEntity } from '../database/inbound-delivery.orm-entity';
import { InboundEventMapper } from '../database/inbound-event.mapper';
import { InboundEventOrmEntity } from '../database/inbound-event.orm-entity';
import { InboundEventRepository } from '../database/inbound-event.repository';
import type { NewDelivery } from '../database/inbound-event.repository.port';
import type { ExternalEvent, InboundDelivery } from '../domain/external-event.types';

/**
 * The inbound-events store against a real Postgres, through the repository the
 * hub uses: the replay defence on `receive` (the same signed bytes under a new
 * delivery id are the delivery already stored), the delivery's `eventCount`
 * across a re-run, and the trigger preview's count of mail that reached the
 * inbox (`matchesTriggerFilter`'s `anyRequires`).
 */
describe('inbound events store (integration)', () => {
  let dataSource: DataSource;
  let store: InboundEventRepository;

  const ORG = testId<OrganizationId>('44444444-4444-4444-8444-444444444444');

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [InboundDeliveryOrmEntity, InboundEventOrmEntity, OutboxMessageSchema],
    });
    await dataSource.initialize();
    store = new InboundEventRepository(
      dataSource,
      dataSource.getRepository(InboundEventOrmEntity),
      new OutboxService(dataSource),
      new InboundEventMapper(),
    );
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'acme', 'acme')`,
      [ORG],
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  function delivery(deliveryId: string, payloadDigest: string, action = 'opened'): NewDelivery {
    return {
      source: 'github',
      deliveryId,
      eventName: 'issues',
      payload: { action },
      payloadDigest,
      correlationId: `corr-${deliveryId}`,
    };
  }

  async function rowsFor(column: 'deliveryId' | 'payloadDigest', value: string) {
    return dataSource.query(`SELECT "id" FROM "inbound_delivery" WHERE "${column}" = $1`, [value]);
  }

  describe('receive', () => {
    it('stores the same signed bytes once, whatever delivery id they claim', async () => {
      const digest = 'a'.repeat(64);

      await expect(store.receive(delivery('replay-1', digest))).resolves.toBe(true);
      // Regression: the replay under a fresh id used to be a second delivery,
      // with its own events and its own automation runs.
      await expect(store.receive(delivery('replay-2', digest))).resolves.toBe(false);

      expect(await rowsFor('payloadDigest', digest)).toHaveLength(1);
      expect(await rowsFor('deliveryId', 'replay-2')).toHaveLength(0);
      const jobs: unknown[] = await dataSource.query(
        `SELECT 1 FROM "outbox_message" WHERE "reason" LIKE '%replay-2%'`,
      );
      expect(jobs).toHaveLength(0);
    });

    it("treats a provider's retry of the same id as before", async () => {
      const digest = 'b'.repeat(64);
      await expect(store.receive(delivery('retry-1', digest))).resolves.toBe(true);
      await expect(store.receive(delivery('retry-1', digest))).resolves.toBe(false);
      expect(await rowsFor('deliveryId', 'retry-1')).toHaveLength(1);
    });

    it('still dedupes different bytes on the delivery id', async () => {
      await expect(store.receive(delivery('same-id', 'c'.repeat(64)))).resolves.toBe(true);
      await expect(store.receive(delivery('same-id', 'd'.repeat(64), 'closed'))).resolves.toBe(
        false,
      );
      expect(await rowsFor('deliveryId', 'same-id')).toHaveLength(1);
    });

    it('leaves rows from before the digest alone', async () => {
      // Two legacy rows with no digest do not collide on the partial unique.
      for (const id of ['legacy-1', 'legacy-2']) {
        await dataSource.query(
          `INSERT INTO "inbound_delivery" ("source", "deliveryId", "eventName", "payload")
           VALUES ('github', $1, 'issues', '{}')`,
          [id],
        );
      }
      const rows = await dataSource.query(
        `SELECT 1 FROM "inbound_delivery" WHERE "deliveryId" LIKE 'legacy-%'`,
      );
      expect(rows).toHaveLength(2);
    });
  });

  describe('restageUnprocessed', () => {
    // What breaks this: two replicas' sweeps staging one delivery twice, a
    // delivery claimed and never staged, or an insert per delivery.
    it('stages each stale delivery once between two sweeps at once, in one insert each', async () => {
      const ids: { id: string }[] = await dataSource.query(
        `INSERT INTO "inbound_delivery" ("source", "deliveryId", "eventName", "payload", "receivedAt")
         SELECT 'github', 'stale-' || n, 'issues', '{}', now() - interval '1 hour'
           FROM generate_series(1, 30) AS n RETURNING "id"`,
      );
      const now = systemClock.now();
      const sweep = () =>
        store.restageUnprocessed(
          now.subtract(Duration.minutes(10)).toDate(),
          now.subtract(Duration.days(1)).toDate(),
          20,
        );

      let restaged = 0;
      const statements = await sentStatements(async () => {
        const answers = await Promise.all([sweep(), sweep()]);
        restaged = answers.reduce((sum, answer) => sum + answer.restaged, 0);
      });
      while (restaged < ids.length) {
        const again = await sweep();
        if (again.restaged === 0) break;
        restaged += again.restaged;
      }

      expect(
        statements.filter(({ sql }) => sql.startsWith('INSERT INTO "outbox_message"')).length,
      ).toBeLessThanOrEqual(2);
      const staged: { id: string }[] = await dataSource.query(
        `SELECT "aggregateId" AS id FROM "outbox_message" WHERE "aggregateId" = ANY($1)`,
        [ids.map((row) => row.id)],
      );
      expect(staged.map((row) => row.id).sort()).toEqual(ids.map((row) => row.id).sort());
    });
  });

  describe('recordProcessed', () => {
    function event(externalId: string): ExternalEvent {
      return {
        source: 'github',
        type: 'issue_opened',
        externalId,
        subject: { kind: 'repository', ref: '1', name: 'acme/atlas' },
        actor: { login: 'someone', isOwnApp: false },
        attributes: {},
        context: {},
        occurredAt: new Date(),
        schemaVersion: 1,
      };
    }

    it("counts the delivery's events, not the last run's", async () => {
      await store.receive(delivery('count-1', 'e'.repeat(64)));
      const [{ id }] = await rowsFor('deliveryId', 'count-1');
      const stored: InboundDelivery = {
        id,
        source: 'github',
        deliveryId: 'count-1',
        eventName: 'issues',
        payload: {},
        receivedAt: new Date(),
      };
      const events = [event('count-1:a'), event('count-1:b')];

      await expect(store.recordProcessed(stored, [ORG], events)).resolves.toBe(2);
      // The re-run a queue that runs a job twice, or the sweep, owes: nothing
      // newly stored, and the count — regression: it was reset to 0 — stays 2.
      await expect(store.recordProcessed(stored, [ORG], events)).resolves.toBe(0);

      const [row] = await dataSource.query(
        `SELECT "eventCount", "status" FROM "inbound_delivery" WHERE "id" = $1`,
        [id],
      );
      expect(row).toEqual({ eventCount: 2, status: 'processed' });
    });
  });

  describe('findMatching', () => {
    // What breaks this: the editor saying a trigger for any mail would have
    // run on mail archived by a filter, which the trigger never fires on.
    it('counts only events holding what an any filter requires, and every event without one', async () => {
      await store.receive(delivery('mail-1', 'f'.repeat(64)));
      const [{ id }] = await rowsFor('deliveryId', 'mail-1');
      const stored: InboundDelivery = {
        id,
        source: 'gmail',
        deliveryId: 'mail-1',
        eventName: 'mail_received',
        payload: {},
        receivedAt: new Date(),
      };
      const mail = (externalId: string, inbox: boolean): ExternalEvent => ({
        source: 'gmail',
        type: 'mail_received',
        externalId,
        subject: { kind: 'gmail_connection', ref: 'conn-1', name: 'ana@gmail.test' },
        actor: { login: 'bo@client.test', isOwnApp: false },
        attributes: { query: inbox ? [] : ['label:invoices'], inbox },
        context: {},
        occurredAt: new Date(),
        schemaVersion: 1,
      });
      await store.recordProcessed(
        stored,
        [ORG],
        [mail('conn-1:in', true), mail('conn-1:archived', false)],
      );
      const query = {
        organizationId: ORG,
        source: 'gmail',
        eventType: 'mail_received',
        subjectRefs: ['conn-1'],
        since: systemClock.now().subtract(Duration.minutes(1)).toDate(),
        sampleSize: 5,
      };

      const inbox = await store.findMatching({ ...query, required: 'inbox' });
      expect(inbox.count).toBe(1);
      expect(inbox.sample.map((event) => event.externalId)).toEqual(['conn-1:in']);
      await expect(store.findMatching(query)).resolves.toMatchObject({ count: 2 });
    });
  });
});
