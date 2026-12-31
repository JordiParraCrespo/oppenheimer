import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { FlagConfigurationChangedDomainEventHandler } from '../application/event-handlers/flag-configuration-changed.domain-event-handler';
import { FlagConfigurationChangedDomainEvent } from '../domain/events/flag-configuration-changed.domain-event';
import { flagChangeRepositoryFake, flagSnapshotFake } from './feature-flags-ports.spec-support';

/** Where `@OnEvent` records its listeners; `@nestjs/event-emitter` does not export the key. */
const EVENT_LISTENER_METADATA = 'EVENT_LISTENER_METADATA';

describe('FlagConfigurationChangedDomainEventHandler', () => {
  it('lets a failure reach the outbox relay, which retries the delivery', () => {
    const listeners = Reflect.getMetadata(
      EVENT_LISTENER_METADATA,
      FlagConfigurationChangedDomainEventHandler.prototype.handle,
    );

    expect(listeners).toEqual([
      {
        event: FlagConfigurationChangedDomainEvent.name,
        options: { suppressErrors: false },
      },
    ]);
  });

  // The relay delivers the stored payload, and one stored before events were
  // dated carries no timestamp: the audit row is then dated by its delivery.
  it.each([
    [
      'when it was raised',
      { timestamp: Date.parse('2026-12-31T08:00:00.000Z') },
      '2026-12-31T08:00:00.000Z',
    ],
    ['when it is delivered, if it does not say', undefined, '2027-01-01T12:00:00.000Z'],
  ])('dates the audit entry of a change by %s', async (_label, metadata, recordedAt) => {
    const changes = flagChangeRepositoryFake({ record: async () => undefined });
    const handler = new FlagConfigurationChangedDomainEventHandler(
      changes,
      flagSnapshotFake({ reload: async () => undefined }),
      new FakeClock(Time.fromDate(new Date('2027-01-01T12:00:00.000Z'))),
    );
    const event = new FlagConfigurationChangedDomainEvent({
      aggregateId: 'flag-1',
      subjectType: 'flag',
      subjectKey: 'api_token_creation',
      action: 'toggled',
      actorId: testId('admin-1'),
      comment: null,
      before: null,
      after: null,
      reason: 'A flag changed',
    });

    await handler.handle({ ...event, metadata } as FlagConfigurationChangedDomainEvent);

    expect(changes.record).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id, createdAt: new Date(recordedAt) }),
    );
  });
});
