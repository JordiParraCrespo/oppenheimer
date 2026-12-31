import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { PullRequestTouchedDomainEvent } from '../domain/events/pull-request-touched.domain-event';
import { OutboxPullRequestTouchesAdapter } from '../infrastructure/outbox-pull-request-touches.adapter';

/**
 * What a webhook says moved is a row before the webhook is answered. What breaks
 * this: an event emitted in process, which a restart or a failed listener loses.
 */
describe('a pull request touch (integration)', () => {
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

  it('waits on the outbox with all its listener reads', async () => {
    const touch = {
      githubRepoId: 42,
      kind: 'closed' as const,
      numbers: [7],
      moved: null,
      headSha: null,
      updatedAt: '2026-12-19T10:00:00Z',
    };
    await new OutboxPullRequestTouchesAdapter(new OutboxService(dataSource)).announce(
      new PullRequestTouchedDomainEvent({ aggregateId: '42', ...touch }),
    );

    expect(
      await dataSource.query(
        `SELECT "eventName", "status", "payload" FROM "outbox_message" WHERE "aggregateId" = '42'`,
      ),
    ).toEqual([
      {
        eventName: PullRequestTouchedDomainEvent.name,
        status: 'pending',
        payload: expect.objectContaining(touch),
      },
    ]);
  });
});
