import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionUnattendedDomainEvent } from '../domain/events/session-unattended.domain-event';
import { OutboxSessionIdleChecksAdapter } from '../infrastructure/outbox-session-idle-checks.adapter';

/**
 * A session found unattended is a row before the check ends. What breaks this:
 * an event emitted in process, which a restart loses along with the reminder.
 */
describe('an unattended session (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('is announced on the outbox, to its workspace', async () => {
    await new OutboxSessionIdleChecksAdapter(new OutboxService(dataSource)).announce(
      new SessionUnattendedDomainEvent({
        aggregateId: testId('session-1'),
        organizationId: testId('org-1'),
        key: 'unattended:session-1:act:2',
        since: '2026-12-30T10:00:00.000Z',
        reason: 'quiet',
      }),
    );

    expect(
      await dataSource.query(
        `SELECT "eventName", "status", "payload" FROM "outbox_message" WHERE "aggregateId" = 'session-1'`,
      ),
    ).toEqual([
      {
        eventName: SessionUnattendedDomainEvent.name,
        status: 'pending',
        payload: expect.objectContaining({ aggregateId: 'session-1', organizationId: 'org-1' }),
      },
    ]);
  });
});
